import { describe, expect, it, vi } from 'vitest'

// Fila das marcações no mercado sem internet: a marcação fica guardada no aparelho, aparece na
// lista, não deixa finalizar e sobe quando a internet volta. Hooks rodados com renderToString.

const mem = new Map<string, string>()
const g = globalThis as Record<string, unknown>
g.localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
}
g.window = globalThis
g.addEventListener ??= () => {}

let semInternet = false
const tabelas: Record<string, Record<string, unknown>[]> = {}
const rede = async () => {
  await new Promise((r) => setTimeout(r, 5))
  if (semInternet) throw new Error('Sem conexão com a internet. Tente de novo.')
}
vi.mock('../../lib/db', () => ({
  novoId: () => Math.random().toString(36).slice(2),
  db: {
    async listar(t: string, filtro?: Record<string, unknown>) {
      await rede()
      return (tabelas[t] ?? []).filter((l) => Object.entries(filtro ?? {}).every(([k, v]) => l[k] === v))
    },
    async salvar(t: string, l: Record<string, unknown>) {
      await rede()
      tabelas[t] = [...(tabelas[t] ?? []).filter((x) => x.id !== l.id), l]
      return l
    },
    async salvarVarios(t: string, ls: Record<string, unknown>[]) {
      await rede()
      tabelas[t] = [...(tabelas[t] ?? []).filter((l) => !ls.some((x) => x.id === l.id)), ...ls]
      return ls
    },
    async atualizar(t: string, id: string, campos: Record<string, unknown>) {
      await rede()
      const l = (tabelas[t] ?? []).find((x) => x.id === id)
      if (!l) return null
      Object.assign(l, campos)
      return l
    },
    async remover(t: string, id: string) {
      await rede()
      tabelas[t] = (tabelas[t] ?? []).filter((l) => l.id !== id)
    },
  },
}))
vi.mock('../../lib/supabase', () => ({ supabase: null, modoLocal: false }))

const item = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  compra_id: 'c1',
  insumo_id: 'i-' + id,
  nome: 'Item ' + id,
  qtd_pedida: 2,
  embalagem_qtd: 1,
  embalagem_unidade: 'kg' as const,
  status: 'pendente' as const,
  qtd_comprada: null,
  preco_pago: null,
  motivo: null,
  sub_insumo_id: null,
  sub_nome: null,
  fora_da_lista: false,
  marcado_por: null,
  ordem: 1,
  ...extra,
})

describe('fila de marcações da compra', () => {
  it('sem internet guarda a marcação, não deixa finalizar e sobe quando a internet volta', async () => {
    const { createElement } = await import('react')
    const { renderToString } = await import('react-dom/server')
    const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
    const api = await import('./api')
    tabelas.compra_itens = [{ ...item('a'), criado_em: 'x', atualizado_em: 'x' }]
    let marcar!: ReturnType<typeof api.useMarcarItem>
    let finalizar!: ReturnType<typeof api.useFinalizarCompra>
    const qc = new QueryClient()
    function Gancho() {
      marcar = api.useMarcarItem()
      finalizar = api.useFinalizarCompra()
      return null
    }
    const render = () => renderToString(createElement(QueryClientProvider, { client: qc }, createElement(Gancho)))
    render()

    semInternet = true
    marcar({ ...item('a'), status: 'comprado', qtd_comprada: 2, preco_pago: 5.555 })
    // item fora da lista, criado no mercado sem internet
    marcar({ ...item('b'), status: 'comprado', qtd_comprada: 1, preco_pago: 3, fora_da_lista: true })
    await new Promise((r) => setTimeout(r, 30))
    // guardada no aparelho (sobrevive a fechar o app)
    const naFila = () => (JSON.parse(mem.get('euforia:compra-fila') ?? '[]') as unknown[]).length
    expect(naFila()).toBe(2)
    expect(tabelas.compra_itens.find((l) => l.id === 'a')?.status).toBe('pendente')

    const compra = { id: 'c1', nome: 'Mercado', local: null, data: '2026-12-13', status: 'aberta' as const, total: null, finalizada_em: null, observacao: null, criado_em: 'x', atualizado_em: 'x' }
    await expect(finalizar.mutateAsync({ compra, total: 14.11, historico: [], insumos: [], lancamentos: [], titulos: [] })).rejects.toThrow(
      /marcações ainda não foram enviadas/,
    )
    expect(tabelas.compras ?? []).toHaveLength(0)

    // internet voltou: finalizar envia a fila antes e dá certo
    semInternet = false
    await finalizar.mutateAsync({ compra, total: 14.11, historico: [], insumos: [], lancamentos: [], titulos: [] })
    expect(tabelas.compras?.[0]?.status).toBe('finalizada')
    const a = tabelas.compra_itens.find((l) => l.id === 'a')!
    expect([a.status, a.qtd_comprada, a.preco_pago]).toEqual(['comprado', 2, 5.56])
    expect(tabelas.compra_itens.find((l) => l.id === 'b')?.status).toBe('comprado')
    expect(naFila()).toBe(0)
  })
})
