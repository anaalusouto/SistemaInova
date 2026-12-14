let atual: null | { id: string; login: string; displayName: string; role: 'estagiario'; adminOverride: boolean; email: null; notifEmail: boolean; avatarUrl: null; escopo: { tipo: 'comunidade'; comunidadeId: string } } = null;
export async function autenticar({data}: {data: {login: string; senha: string}}) { if (!['a','b'].includes(data.login) || data.senha !== 'teste-'+data.login) return null; atual={id:data.login,login:data.login,displayName:'Conta '+data.login,role:'estagiario',adminOverride:false,email:null,notifEmail:false,avatarUrl:null,escopo:{tipo:'comunidade',comunidadeId:data.login}}; return {...atual}; }
export async function obterSessao(){return atual;}
export async function encerrarSessao(){atual=null;}
export async function listarComunidadesTeste(){return atual?[{id:atual.id,nome:'Comunidade '+atual.id.toUpperCase()}]:[];}
export async function registrarPresenca(){} export async function listarPessoas(){return [];} export async function verificarAdmin(){return false;}
export async function atualizarPreferenciasNotificacao(){} export async function atualizarNomeExibicao(){} export async function atualizarLogin(){} export async function atualizarEmail(){} export async function atualizarSenha(){} export async function atualizarAvatar(){}
