import React from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { AuthProvider, useAuth } from '../../src/app/auth/authStore';
import { LoginScreen } from '../../src/app/auth/LoginScreen';
import { listarComunidadesTeste } from './servidor-ficticio';
import '../../src/styles.css';

function Conteudo() {
  const { user, signOut } = useAuth();
  const comunidades = useQuery({ queryKey: ['orgs'], queryFn: listarComunidadesTeste, enabled: !!user });
  return user ? <main><h1>Teste isolado · dados fictícios</h1><p>Conta: {user.login}</p><p>Vínculo: {user.escopo?.tipo === 'comunidade' ? user.escopo.comunidadeId : 'ausente'}</p><button onClick={signOut}>Sair</button><h2>Comunidades acessíveis</h2>{comunidades.data?.map(o => <p key={o.id}>{o.nome}</p>)}</main> : <LoginScreen/>;
}
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={new QueryClient()}><AuthProvider><Conteudo/></AuthProvider></QueryClientProvider>);
