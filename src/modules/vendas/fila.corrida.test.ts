import { describe, expect, it, vi } from 'vitest'

// Desfazer logo após vender, com a venda subindo devagar (internet lenta): a venda não pode
// ficar "concluída" na nuvem. Roda os hooks com renderToString (sem DOM) e um banco falso lento.

const mem = new Map<string, string>()
const g = globalThis as Record<string, unknown>
g.localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
}
g.window = globalThis
g.addEventListener ??= () => {}

const tabelas: Record<string, Record<string, unknown>[]> = {}
let semInternet = false
const espera = async () => {
  await new Promise((r) => setTimeout(r, 30))
  if (semInternet) throw new Error('Failed to fetch')
}
vi.mock('../../lib/db', () => ({
  novoId: () => Math.random().toString(36).slice(2),
  db: {
    async listar(t: string, filtro?: Record<string, unknown>) {
      await espera()
      return (tabelas[t] ?? []).filter((l) => Object.entries(filtro ?? {}).every(([k, v]) => l[k] === v))
    },
    async buscar(t: string, id: string) {
      await espera()
      return (tabelas[t] ?? []).find((l) => l.id === id) ?? null
    },
    async salvarVarios(t: string, ls: Record<string, unknown>[]) {
      await espera()
      tabelas[t] = [...(tabelas[t] ?? []).filter((l) => !ls.some((x) => x.id === l.id)), ...ls]
      return ls
    },
    async atualizar(t: string, id: string, campos: Record<string, unknown>) {
      await espera()
      const l = (tabelas[t] ?? []).find((x) => x.id === id)
      if (!l) return null
      Object.assign(l, campos)
      return l
    },
    async remover(t: string, id: string) {
      await espera()
      tabelas[t] = (tabelas[t] ?? []).filter((l) => l.id !== id)
    },
  },
}))
vi.mock('../../lib/supabase', () => ({ supabase: null, modoLocal: false }))

async function montar() {
  const { createElement } = await import('react')
  const { renderToString } = await import('react-dom/server')
  const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
  const api = await import('./api')
  const r = {} as { registrar: ReturnType<typeof api.useRegistrarVenda>; cancelar: ReturnType<typeof api.useCancelarVenda> }
  function Gancho() {
    r.registrar = api.useRegistrarVenda()
    r.cancelar = api.useCancelarVenda()
    return null
  }
  renderToString(createElement(QueryClientProvider, { client: new QueryClient() }, createElement(Gancho)))
  return r
}

const vendaDe = (id: string) => ({
  id,
  data: '2026-12-13',
  canal: 'balcao' as const,
  cliente: null,
  itens: [{ produto_id: 'p', variacao_id: 'x', nome: 'Bolo', qtd: 1, preco: 10 }],
  pagamentos: [{ forma: 'pix' as const, valor: 10 }],
  subtotal: 10,
  desconto: 0,
  total: 10,
  troco: 0,
  taxas: 0,
  status: 'concluida' as const,
  motivo_cancelamento: null,
  fechamento_id: null,
  feito_por: null,
  observacao: null,
  criado_em: new Date().toISOString(),
})

describe('fila de vendas', () => {
  it('Desfazer com a venda tentando subir sem internet: some sem erro e não sobe depois', async () => {
    const { registrar, cancelar } = await montar()
    semInternet = true
    const venda = vendaDe('v0')
    registrar(venda, [])
    await new Promise((r) => setTimeout(r, 10))
    await cancelar.mutateAsync({ venda: { ...venda, atualizado_em: venda.criado_em }, motivo: 'Desfeita' })
    semInternet = false
    await new Promise((r) => setTimeout(r, 200))
    expect((tabelas.vendas ?? []).some((v) => v.id === 'v0')).toBe(false)
  })

  it('Desfazer enquanto a venda sobe não deixa a venda concluída na nuvem', async () => {
    const { registrar, cancelar } = await montar()
    const venda = vendaDe('v1')
    registrar(venda, [])
    await new Promise((r) => setTimeout(r, 10)) // o envio já começou (buscar em andamento)
    await cancelar.mutateAsync({ venda: { ...venda, atualizado_em: venda.criado_em }, motivo: 'Desfeita' })
    await new Promise((r) => setTimeout(r, 300))
    const naNuvem = (tabelas.vendas ?? []).find((v) => v.id === 'v1')
    expect(naNuvem === undefined || naNuvem.status === 'cancelada').toBe(true)
  })
})
