import type { Session } from '@supabase/supabase-js'
import { useQueryClient } from '@tanstack/react-query'
import { log } from '../lib/log'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { supabase } from '../lib/supabase'

interface EstadoAuth {
  carregando: boolean
  /** E-mail de quem está usando; "modo local" quando o Supabase não está configurado. */
  usuario: string | null
  sair: () => Promise<void>
}

const Contexto = createContext<EstadoAuth>({ carregando: true, usuario: null, sair: async () => {} })

export function useAuth() {
  return useContext(Contexto)
}

export function ProvedorAuth({ children }: { children: ReactNode }) {
  const [sessao, setSessao] = useState<Session | null>(null)
  const [carregando, setCarregando] = useState(!!supabase)
  const queryClient = useQueryClient()

  useEffect(() => {
    if (!supabase) return
    supabase.auth.getSession().then(({ data, error }) => {
      if (error) log.error('auth', `Não deu para ler a sessão: ${error.message}`)
      else log.info('auth', data.session ? 'Sessão ativa' : 'Sem sessão (tela de entrar)')
      setSessao(data.session)
      setCarregando(false)
    })
    const { data } = supabase.auth.onAuthStateChange((evento, s) => {
      // TOKEN_REFRESHED acontece toda hora: só em debug
      log[evento === 'TOKEN_REFRESHED' ? 'debug' : 'info']('auth', `Evento de login: ${evento}`)
      // Saiu (ou a sessão venceu): os dados guardados no aparelho (euforia-cache, com o financeiro)
      // não ficam para quem usar o navegador depois. As filas de envio (vendas, compras) ficam:
      // são vendas/compras ainda não enviadas e sobem no próximo login.
      if (evento === 'SIGNED_OUT') {
        queryClient.clear()
        try {
          localStorage.removeItem('euforia-cache')
        } catch {
          /* sem armazenamento: nada guardado */
        }
      }
      setSessao(s)
    })
    return () => data.subscription.unsubscribe()
  }, [queryClient])

  const valor: EstadoAuth = supabase
    ? {
        carregando,
        usuario: sessao?.user.email ?? null,
        sair: async () => {
          // 'local': sair neste aparelho não desconecta o outro celular/computador da mesma pessoa
          const { error } = await supabase!.auth.signOut({ scope: 'local' })
          if (error) log.warn('auth', `Erro ao sair: ${error.message}`)
        },
      }
    : { carregando: false, usuario: 'modo local', sair: async () => {} }

  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>
}
