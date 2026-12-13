import { beforeEach, describe, expect, it, vi } from 'vitest'

// Coluna com undefined = "não enviada": não apaga o valor antigo (modo local) nem vira default
// da tabela no upsert de várias linhas (Supabase).

const chamadas = vi.hoisted(() => [] as { metodo: string; valores: unknown; opcoes?: unknown }[])

vi.mock('./supabase', () => {
  const linhasDe = (v: unknown) => (Array.isArray(v) ? v : [v])
  const construtor = () => {
    let valores: unknown
    const q = {
      upsert(v: unknown, opcoes?: unknown) {
        valores = v
        chamadas.push({ metodo: 'upsert', valores: v, opcoes })
        return q
      },
      update(v: unknown) {
        valores = v
        chamadas.push({ metodo: 'update', valores: v })
        return q
      },
      eq: () => q,
      select: () => q,
      single: async () => ({ data: linhasDe(valores)[0], error: null }),
      maybeSingle: async () => ({ data: linhasDe(valores)[0], error: null }),
      then: (ok: (r: unknown) => void) => ok({ data: linhasDe(valores), error: null }),
    }
    return q
  }
  return {
    get supabase() {
      return globalThis.__comSupabase ? { from: construtor } : null
    },
  }
})

interface Linha {
  id: string
  nome: string
  obs?: string
}

declare global {
  var __comSupabase: boolean | undefined
}

function armazenamento() {
  const m = new Map<string, string>()
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  }
}

beforeEach(() => {
  vi.resetModules()
  chamadas.length = 0
  vi.stubGlobal('localStorage', armazenamento())
})

describe('modo local', () => {
  it('undefined não apaga a coluna na atualização', async () => {
    globalThis.__comSupabase = false
    const { db } = await import('./db')
    await db.salvar<Linha>('t', { id: 'a', nome: 'Bolo', obs: 'guardar' })
    await db.salvar<Linha>('t', { id: 'a', nome: 'Bolo 2', obs: undefined })
    await db.salvarVarios<Linha>('t', [{ id: 'a', nome: 'Bolo 3', obs: undefined }])
    await db.atualizar<Linha>('t', 'a', { obs: undefined, nome: 'Bolo 4' })
    expect(await db.buscar('t', 'a')).toEqual({ id: 'a', nome: 'Bolo 4', obs: 'guardar' })
  })
})

describe('Supabase', () => {
  it('upsert de várias linhas não manda coluna undefined na lista de colunas', async () => {
    globalThis.__comSupabase = true
    const { db } = await import('./db')
    await db.salvarVarios<Linha>('t', [
      { id: 'a', nome: 'A', obs: undefined },
      { id: 'b', nome: 'B' },
    ])
    // as duas linhas têm as mesmas colunas de verdade: vão juntas, numa transação só
    const upserts = chamadas.filter((c) => c.metodo === 'upsert')
    expect(upserts).toHaveLength(1)
    for (const l of upserts[0].valores as object[]) expect(Object.keys(l).sort()).toEqual(['id', 'nome'])
  })

  it('update e upsert de uma linha não levam undefined', async () => {
    globalThis.__comSupabase = true
    const { db } = await import('./db')
    await db.salvar<Linha>('t', { id: 'a', nome: 'A', obs: undefined })
    await db.atualizar<Linha>('t', 'a', { nome: 'B', obs: undefined })
    expect(chamadas.map((c) => Object.keys(c.valores as object).sort())).toEqual([['id', 'nome'], ['nome']])
  })
})
