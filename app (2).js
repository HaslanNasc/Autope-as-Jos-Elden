// =====================================================================
//  Autopeças José Elden — sistema de gestão (estoque + financeiro)
//  Site estático: HTML + CSS + JS + Supabase
// =====================================================================
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

/* ------------------------------------------------------------------ */
/*  ESTADO                                                             */
/* ------------------------------------------------------------------ */
const LS_THEME = 'aje_tema';
const LS_URL = 'aje_supabase_url';
const LS_KEY = 'aje_supabase_key';

let sb = null;
let sessao = null;
let perfil = null;
let tela = 'estoque';
let recuperando = false;

let pecas = [];
let movs = [];
let sols = [];
let fin = [];
let perfis = [];

let filtro = { q: '', cat: '', cond: '', marca: '', disp: '', min: '', max: '', de: '', ate: '' };
let finFiltro = { de: '', ate: '', preset: 'mes', tipo: '', cat: '', q: '' };
let relModo = 'mes';
let relDados = null;
let solFiltro = 'todas';
let movFiltro = { q: '', acao: '' };

const PAPEIS = ['admin', 'gerente', 'funcionario', 'pendente'];
const PAPEL_ROTULO = { admin: 'Administrador', gerente: 'Gerente', funcionario: 'Funcionário', pendente: 'Pendente' };
const COND_ROTULO = { nova: 'Nova', seminova: 'Seminova', usada: 'Usada' };
const CAT_FIN = [
  { v: 'venda', r: 'Venda', tipo: 'entrada' },
  { v: 'devolucao', r: 'Devolução', tipo: 'saida' },
  { v: 'compra', r: 'Compra de peças', tipo: 'saida' },
  { v: 'despesa', r: 'Despesa', tipo: 'saida' },
  { v: 'salario', r: 'Salário', tipo: 'saida' },
  { v: 'investimento', r: 'Investimento', tipo: 'saida' },
  { v: 'outros', r: 'Outros', tipo: null },
];
const CAT_FIN_ROTULO = CAT_FIN.reduce((a, c) => (a[c.v] = c.r, a), {});
const ACAO_ROTULO = {
  criacao: 'Cadastro', atualizacao: 'Alteração', exclusao: 'Exclusão', venda: 'Venda',
  aprovacao: 'Aprovação', recusa: 'Recusa', financeiro: 'Lançamento financeiro',
};

/* ------------------------------------------------------------------ */
/*  UTILIDADES                                                         */
/* ------------------------------------------------------------------ */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function brl(v) {
  return (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}
function n(v) { const x = parseFloat(String(v ?? '').replace(',', '.')); return isNaN(x) ? 0 : x; }
function pad2(x) { return String(x).padStart(2, '0'); }
function hojeISO() { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }
function dataHora(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d)) return '—';
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
function dataBR(iso) {
  if (!iso) return '—';
  const p = String(iso).slice(0, 10).split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : String(iso);
}
function iniciais(txt) {
  return String(txt || '').trim().split(/\s+/).slice(0, 2).map((p) => p[0] || '').join('').toUpperCase() || '?';
}

function toast(msg, tipo = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + tipo;
  el.textContent = msg;
  $('#toast-root').appendChild(el);
  setTimeout(() => el.remove(), 4500);
}

function abrirModal({ titulo, corpo, rodape = '', largura = '' }) {
  $('#modal-root').innerHTML = `
    <div class="overlay" data-overlay>
      <div class="modal ${largura}" role="dialog" aria-modal="true">
        <div class="modal-head"><h3>${esc(titulo)}</h3><button class="modal-close" data-fechar aria-label="Fechar">&times;</button></div>
        <div class="modal-body">${corpo}</div>
        ${rodape ? `<div class="modal-foot">${rodape}</div>` : ''}
      </div>
    </div>`;
  const ov = $('#modal-root .overlay');
  ov.addEventListener('mousedown', (e) => { if (e.target === ov) fecharModal(); });
  $('#modal-root [data-fechar]').addEventListener('click', fecharModal);
}
function fecharModal() { $('#modal-root').innerHTML = ''; }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fecharModal(); });

function aplicarTema() {
  const salvo = localStorage.getItem(LS_THEME);
  const escuro = salvo ? salvo === 'escuro' : matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.setAttribute('data-theme', escuro ? 'dark' : 'light');
}
function alternarTema() {
  const atual = document.documentElement.getAttribute('data-theme');
  const novo = atual === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', novo);
  localStorage.setItem(LS_THEME, novo === 'dark' ? 'escuro' : 'claro');
  if (relDados) desenharGrafico();
}

function ehGestor() { return perfil && (perfil.papel === 'admin' || perfil.papel === 'gerente'); }

function msgErro(e) {
  const m = (e && (e.message || e.error_description || e.msg)) || String(e || 'Erro inesperado');
  const mapa = [
    [/Invalid login credentials/i, 'E-mail ou senha inválidos.'],
    [/Email not confirmed/i, 'Confirme seu e-mail antes de entrar.'],
    [/User already registered/i, 'Este e-mail já tem conta. Tente entrar.'],
    [/Password should be at least/i, 'A senha precisa ter pelo menos 6 caracteres.'],
    [/For security purposes/i, 'Muitas tentativas. Aguarde alguns segundos e tente de novo.'],
    [/row-level security/i, 'Sem permissão para esta ação (regras do banco).'],
    [/duplicate key/i, 'Registro duplicado.'],
    [/Failed to fetch/i, 'Não foi possível conectar ao banco. Confira a internet e a chave do Supabase.'],
  ];
  for (const [re, txt] of mapa) if (re.test(m)) return txt;
  return m;
}

/* ------------------------------------------------------------------ */
/*  INICIALIZAÇÃO                                                      */
/* ------------------------------------------------------------------ */
function credenciais() {
  return {
    url: (SUPABASE_URL || localStorage.getItem(LS_URL) || '').trim(),
    key: (SUPABASE_ANON_KEY || localStorage.getItem(LS_KEY) || '').trim(),
  };
}

function iniciar() {
  aplicarTema();
  const { url, key } = credenciais();
  if (!url || !key) { renderSetup(); return; }
  try {
    sb = createClient(url, key);
  } catch (e) {
    renderSetup('Não foi possível iniciar a conexão. Confira o endereço e a chave.');
    return;
  }
  sb.auth.onAuthStateChange(async (evento, session) => {
    if (evento === 'PASSWORD_RECOVERY') { recuperando = true; sessao = session; renderRedefinir(); return; }
    if (recuperando) return;
    sessao = session;
    if (!session) { perfil = null; renderAuth(); return; }
    await carregarPerfil();
    rotear();
  });
}

async function carregarPerfil() {
  const uid = sessao.user.id;
  let { data, error } = await sb.from('profiles').select('*').eq('id', uid).maybeSingle();
  if (error) { toast(msgErro(error), 'err'); }
  if (!data) {
    // perfil ainda não existe (SQL do trigger não rodou): tenta criar como pendente
    const nome = sessao.user.user_metadata?.nome || '';
    const r = await sb.from('profiles').insert({ id: uid, email: sessao.user.email, nome, papel: 'pendente' });
    if (r.error) { toast(msgErro(r.error), 'err'); }
    const r2 = await sb.from('profiles').select('*').eq('id', uid).maybeSingle();
    data = r2.data;
  }
  perfil = data;
}

function rotear() {
  if (!perfil) { renderSemPerfil(); return; }
  if (perfil.papel === 'pendente') { renderPendente(); return; }
  if (!perfil.ativo) { renderBloqueado(); return; }
  renderShell();
}

/* ------------------------------------------------------------------ */
/*  TELAS DE ENTRADA                                                   */
/* ------------------------------------------------------------------ */
function renderSetup(erro = '') {
  $('#app').innerHTML = `
    <div class="auth-wrap">
      <div class="card auth-card">
        <div class="brand">
          <div class="brand-mark">JE</div>
          <div><div class="brand-name">Autopeças José Elden</div><div class="brand-sub">Gestão</div></div>
        </div>
        <h1>Conectar ao Supabase</h1>
        <p class="sub">Cole abaixo o endereço do projeto e a chave <b>anon</b> (Project Settings → API). Isso fica só neste navegador.</p>
        ${erro ? `<div class="auth-msg err">${esc(erro)}</div>` : ''}
        <form id="form-setup" class="grid">
          <div class="field"><label>Project URL</label>
            <input class="input" id="s-url" placeholder="https://xxxxx.supabase.co" required></div>
          <div class="field"><label>Chave anon (public)</label>
            <input class="input" id="s-key" placeholder="eyJhbGciOi..." required></div>
          <button class="btn btn-primary" type="submit">Salvar e conectar</button>
        </form>
        <p class="hint">Passo a passo completo no arquivo LEIA-ME.md que veio junto.</p>
      </div>
    </div>`;
  $('#form-setup').addEventListener('submit', (e) => {
    e.preventDefault();
    const url = $('#s-url').value.trim();
    const key = $('#s-key').value.trim();
    if (!/^https:\/\//.test(url)) { toast('O endereço precisa começar com https://', 'err'); return; }
    localStorage.setItem(LS_URL, url);
    localStorage.setItem(LS_KEY, key);
    location.reload();
  });
}

function renderAuth(modo = 'entrar', msg = '', tipo = '') {
  const entrar = modo === 'entrar';
  $('#app').innerHTML = `
    <div class="auth-wrap">
      <div class="card auth-card">
        <div class="brand">
          <div class="brand-mark">JE</div>
          <div><div class="brand-name">Autopeças José Elden</div><div class="brand-sub">Estoque · Financeiro</div></div>
        </div>
        <h1>${entrar ? 'Entrar no sistema' : 'Criar conta'}</h1>
        <p class="sub">${entrar
          ? 'Use o e-mail e a senha cadastrados.'
          : 'Contas novas entram como pendentes e precisam ser aprovadas pelo administrador.'}</p>
        ${msg ? `<div class="auth-msg ${tipo}">${esc(msg)}</div>` : ''}
        <form id="form-auth" class="grid">
          ${entrar ? '' : `<div class="field"><label>Nome completo</label>
            <input class="input" id="a-nome" autocomplete="name" required></div>`}
          <div class="field"><label>E-mail</label>
            <input class="input" id="a-email" type="email" autocomplete="email" required></div>
          <div class="field"><label>Senha</label>
            <input class="input" id="a-senha" type="password" autocomplete="current-password" minlength="6" required></div>
          <button class="btn btn-primary" type="submit">${entrar ? 'Entrar' : 'Criar conta'}</button>
        </form>
        <div class="auth-foot">
          <button class="link-btn" id="btn-trocar">${entrar ? 'Não tenho conta — cadastrar' : 'Já tenho conta — entrar'}</button>
          ${entrar ? '<button class="link-btn" id="btn-esqueci">Esqueci a senha</button>' : ''}
        </div>
        <div class="auth-foot" style="border-top:1px solid var(--border); padding-top:10px">
          <button class="link-btn" id="btn-tema" type="button">Alternar modo claro/escuro</button>
          <button class="link-btn" id="btn-conexao" type="button">Trocar conexão</button>
        </div>
      </div>
    </div>`;

  $('#btn-tema').addEventListener('click', alternarTema);
  $('#btn-trocar').addEventListener('click', () => renderAuth(entrar ? 'cadastrar' : 'entrar'));
  $('#btn-conexao').addEventListener('click', () => { localizarConexao(); });
  const bEsqueci = $('#btn-esqueci');
  if (bEsqueci) bEsqueci.addEventListener('click', pedirReset);

  $('#form-auth').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = $('#a-email').value.trim();
    const senha = $('#a-senha').value;
    const btn = e.target.querySelector('button[type=submit]');
    btn.disabled = true;
    btn.textContent = 'Aguarde...';
    try {
      if (entrar) {
        const { error } = await sb.auth.signInWithPassword({ email, password: senha });
        if (error) throw error;
      } else {
        const nome = $('#a-nome').value.trim();
        const { data, error } = await sb.auth.signUp({ email, password: senha, options: { data: { nome }, emailRedirectTo: location.href.split('#')[0] } });
        if (error) throw error;
        if (!data.session) {
          renderAuth('entrar', 'Cadastro feito. Confirme pelo link enviado ao seu e-mail e depois entre.', 'ok');
          return;
        }
        toast('Conta criada. Aguarde a aprovação do administrador.', 'ok');
      }
    } catch (err) {
      renderAuth(modo, msgErro(err), 'err');
    }
  });
}

function localizarConexao() {
  const { url, key } = credenciais();
  abrirModal({
    titulo: 'Conexão com o Supabase',
    corpo: `
      <form id="form-conn" class="grid">
        <div class="field"><label>Project URL</label><input class="input" id="c-url" value="${esc(url)}" required></div>
        <div class="field"><label>Chave anon (public)</label><input class="input" id="c-key" value="${esc(key)}" required></div>
        <p class="hint">Para apagar esta configuração do navegador, limpe o campo e salve — o site volta a pedir na próxima abertura.</p>
      </form>`,
    rodape: `<button class="btn btn-ghost" id="c-cancelar">Cancelar</button>
             <button class="btn btn-primary" type="submit" form="form-conn">Salvar</button>`,
  });
  $('#c-cancelar').addEventListener('click', fecharModal);
  $('#form-conn').addEventListener('submit', (e) => {
    e.preventDefault();
    localStorage.setItem(LS_URL, $('#c-url').value.trim());
    localStorage.setItem(LS_KEY, $('#c-key').value.trim());
    location.reload();
  });
}

async function pedirReset() {
  const email = prompt('Digite o e-mail cadastrado para receber o link de nova senha:');
  if (!email) return;
  try {
    const { error } = await sb.auth.resetPasswordForEmail(email.trim(), { redirectTo: location.href.split('#')[0] });
    if (error) throw error;
    toast('Link de recuperação enviado. Confira sua caixa de entrada.', 'ok');
  } catch (err) { toast(msgErro(err), 'err'); }
}

function renderRedefinir() {
  $('#app').innerHTML = `
    <div class="auth-wrap">
      <div class="card auth-card">
        <div class="brand"><div class="brand-mark">JE</div>
          <div><div class="brand-name">Autopeças José Elden</div><div class="brand-sub">Nova senha</div></div></div>
        <h1>Definir nova senha</h1>
        <p class="sub">Digite a senha nova duas vezes.</p>
        <form id="form-reset" class="grid">
          <div class="field"><label>Nova senha</label><input class="input" id="r-senha" type="password" minlength="6" required></div>
          <div class="field"><label>Repita a senha</label><input class="input" id="r-senha2" type="password" minlength="6" required></div>
          <button class="btn btn-primary" type="submit">Salvar senha</button>
        </form>
      </div>
    </div>`;
  $('#form-reset').addEventListener('submit', async (e) => {
    e.preventDefault();
    const a = $('#r-senha').value, b = $('#r-senha2').value;
    if (a.length < 6) { toast('A senha precisa ter pelo menos 6 caracteres.', 'err'); return; }
    if (a !== b) { toast('As senhas não são iguais.', 'err'); return; }
    const { error } = await sb.auth.updateUser({ password: a });
    if (error) { toast(msgErro(error), 'err'); return; }
    recuperando = false;
    history.replaceState(null, '', location.pathname);
    toast('Senha alterada. Bem-vindo de volta!', 'ok');
    location.reload();
  });
}

function renderPendente() {
  $('#app').innerHTML = `
    <div class="auth-wrap"><div class="card auth-card">
      <div class="brand"><div class="brand-mark">JE</div>
        <div><div class="brand-name">Autopeças José Elden</div><div class="brand-sub">Acesso pendente</div></div></div>
      <h1>Conta aguardando aprovação</h1>
      <p class="sub">Seu cadastro (<b>${esc(sessao?.user?.email || '')}</b>) foi recebido. O administrador precisa liberar seu acesso na aba <b>Usuários</b>.</p>
      <button class="btn" id="btn-sair">Sair</button>
    </div></div>`;
  $('#btn-sair').addEventListener('click', sair);
}

function renderBloqueado() {
  $('#app').innerHTML = `
    <div class="auth-wrap"><div class="card auth-card">
      <div class="brand"><div class="brand-mark">JE</div>
        <div><div class="brand-name">Autopeças José Elden</div><div class="brand-sub">Acesso desativado</div></div></div>
      <h1>Sua conta está desativada</h1>
      <p class="sub">Fale com o administrador para reativar o acesso.</p>
      <button class="btn" id="btn-sair">Sair</button>
    </div></div>`;
  $('#btn-sair').addEventListener('click', sair);
}

function renderSemPerfil() {
  $('#app').innerHTML = `
    <div class="auth-wrap"><div class="card auth-card">
      <h1>Perfil não encontrado</h1>
      <p class="sub">Sua conta existe, mas o perfil não foi criado. Rode novamente o arquivo <b>1-BANCO-DE-DADOS.sql</b> no Supabase (SQL Editor) e entre de novo.</p>
      <button class="btn" id="btn-sair">Sair</button>
    </div></div>`;
  $('#btn-sair').addEventListener('click', sair);
}

async function sair() {
  await sb.auth.signOut();
  perfil = null; sessao = null;
  pecas = []; movs = []; sols = []; fin = []; perfis = [];
  renderAuth();
}

/* ------------------------------------------------------------------ */
/*  SHELL (menu + conteúdo)                                            */
/* ------------------------------------------------------------------ */
const MENU = [
  { id: 'estoque', rotulo: 'Estoque', ico: '📦', todos: true },
  { id: 'movimentacoes', rotulo: 'Histórico', ico: '🕘', todos: true },
  { id: 'solicitacoes', rotulo: 'Solicitações', ico: '📨', todos: true },
  { id: 'financeiro', rotulo: 'Financeiro', ico: '💰', gestor: true },
  { id: 'relatorios', rotulo: 'Relatórios', ico: '📊', gestor: true },
  { id: 'usuarios', rotulo: 'Usuários', ico: '👥', gestor: true },
];

function renderShell() {
  const itens = MENU.filter((m) => m.todos || (m.gestor && ehGestor()));
  if (!itens.some((i) => i.id === tela)) tela = 'estoque';
  const nav = itens.map((i) => `
    <button class="nav-item ${tela === i.id ? 'active' : ''}" data-nav="${i.id}">
      <span class="nav-ico">${i.ico}</span><span>${i.rotulo}</span>
    </button>`).join('');

  $('#app').innerHTML = `
    <div class="shell">
      <aside class="sidebar">
        <div class="brand">
          <div class="brand-mark">JE</div>
          <div><div class="brand-name">Autopeças José Elden</div><div class="brand-sub">Gestão</div></div>
        </div>
        <nav class="nav">${nav}</nav>
        <div class="sidebar-foot">
          <div class="who"><b>${esc(perfil.nome || sessao.user.email)}</b><span>${esc(PAPEL_ROTULO[perfil.papel] || perfil.papel)}</span></div>
          <button class="btn btn-sm" id="btn-tema">🌗 Tema</button>
          <button class="btn btn-sm" id="btn-sair">Sair</button>
        </div>
      </aside>
      <main class="main">
        <header class="topbar">
          <div class="brand"><div class="brand-mark">JE</div>
            <div><div class="brand-name">Autopeças José Elden</div><div class="brand-sub">Gestão</div></div></div>
          <div style="display:flex; gap:6px">
            <button class="btn btn-sm btn-icon" id="btn-tema-top" aria-label="Tema">🌗</button>
            <button class="btn btn-sm" id="btn-sair-top">Sair</button>
          </div>
        </header>
        <div class="content" id="conteudo"></div>
      </main>
    </div>`;

  $$('[data-nav]').forEach((b) => b.addEventListener('click', () => mudarTela(b.dataset.nav)));
  $('#btn-tema').addEventListener('click', alternarTema);
  $('#btn-tema-top').addEventListener('click', alternarTema);
  $('#btn-sair').addEventListener('click', sair);
  $('#btn-sair-top').addEventListener('click', sair);

  renderTela();
}

function mudarTela(id) {
  tela = id;
  renderShell();
}

async function renderTela() {
  const alvo = $('#conteudo');
  if (!alvo) return;
  try {
    if (tela === 'estoque') await telaEstoque(alvo);
    else if (tela === 'movimentacoes') await telaMovimentacoes(alvo);
    else if (tela === 'solicitacoes') await telaSolicitacoes(alvo);
    else if (tela === 'financeiro') await telaFinanceiro(alvo);
    else if (tela === 'relatorios') await telaRelatorios(alvo);
    else if (tela === 'usuarios') await telaUsuarios(alvo);
  } catch (e) {
    console.error(e);
    alvo.innerHTML = `<div class="card card-pad"><h3>Algo deu errado</h3><p class="hint">${esc(msgErro(e))}</p></div>`;
  }
}

function cabecalho(titulo, sub, acoes = '') {
  return `
    <div class="page-head">
      <div><h1>${esc(titulo)}</h1><p>${esc(sub)}</p></div>
      <div style="display:flex; gap:8px; flex-wrap:wrap">${acoes}</div>
    </div>`;
}

/* ------------------------------------------------------------------ */
/*  DADOS                                                              */
/* ------------------------------------------------------------------ */
async function carregarPecas() {
  const { data, error } = await sb.from('pecas').select('*').eq('ativo', true).order('nome');
  if (error) throw error;
  pecas = data || [];
}

async function carregarMovs() {
  const { data, error } = await sb.from('movimentacoes').select('*').order('criado_em', { ascending: false }).limit(800);
  if (error) throw error;
  movs = data || [];
}

async function carregarSols() {
  const { data, error } = await sb.from('solicitacoes').select('*').order('criado_em', { ascending: false }).limit(500);
  if (error) throw error;
  sols = data || [];
}

async function carregarFin() {
  if (!ehGestor()) { fin = []; return; }
  const { data, error } = await sb.from('financeiro').select('*').eq('ativo', true).order('data', { ascending: false }).limit(4000);
  if (error) throw error;
  fin = data || [];
}

async function carregarPerfis() {
  if (!ehGestor()) { perfis = []; return; }
  const { data, error } = await sb.from('profiles').select('*').order('criado_em', { ascending: true });
  if (error) throw error;
  perfis = data || [];
}

async function registrarMov(itens) {
  if (!itens.length) return;
  const base = {
    usuario_id: sessao.user.id,
    usuario_email: sessao.user.email,
    usuario_nome: perfil?.nome || '',
  };
  const { error } = await sb.from('movimentacoes').insert(itens.map((i) => ({ ...base, ...i })));
  if (error) console.warn('Falha ao gravar histórico:', error.message);
}

/* ------------------------------------------------------------------ */
/*  ESTOQUE                                                            */
/* ------------------------------------------------------------------ */
const CAMPOS_PECA = [
  ['codigo', 'Código / SKU'], ['nome', 'Nome da peça'], ['categoria', 'Categoria'],
  ['subcategoria', 'Subcategoria'], ['marca', 'Marca'], ['modelo', 'Modelo / veículo'],
  ['condicao', 'Condição'], ['quantidade', 'Quantidade'], ['preco_compra', 'Preço de compra'],
  ['preco_venda', 'Preço de venda'], ['local', 'Localização no estoque'],
  ['conservacao', 'Estado de conservação'], ['observacoes', 'Observações'], ['avarias', 'Avarias / defeitos'],
];

function opcoesCategorias() {
  return [...new Set(pecas.map((p) => p.categoria).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}
function opcoesMarcas() {
  return [...new Set(pecas.map((p) => p.marca).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

async function telaEstoque(alvo) {
  await carregarPecas();
  const gestor = ehGestor();
  const cats = opcoesCategorias();
  const marcas = opcoesMarcas();

  alvo.innerHTML = `
    ${cabecalho('Estoque', 'Consulte peças, preços, quantidades e avarias.',
      gestor ? `<button class="btn btn-primary" id="btn-nova">+ Nova peça</button>` : '')}
    <div class="card">
      <div class="toolbar">
        <input class="input search" id="f-q" placeholder="Buscar por nome, código, marca, modelo..." value="${esc(filtro.q)}">
        <select class="select" id="f-cat"><option value="">Categoria</option>${cats.map((c) => `<option ${filtro.cat === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
        <select class="select" id="f-cond"><option value="">Condição</option><option value="nova" ${filtro.cond === 'nova' ? 'selected' : ''}>Nova</option><option value="seminova" ${filtro.cond === 'seminova' ? 'selected' : ''}>Seminova</option><option value="usada" ${filtro.cond === 'usada' ? 'selected' : ''}>Usada</option></select>
        <select class="select" id="f-marca"><option value="">Marca</option>${marcas.map((m) => `<option ${filtro.marca === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select>
        <select class="select" id="f-disp"><option value="">Disponibilidade</option><option value="sim" ${filtro.disp === 'sim' ? 'selected' : ''}>Com estoque</option><option value="nao" ${filtro.disp === 'nao' ? 'selected' : ''}>Sem estoque</option></select>
        <div class="toolbar-row">
          <input class="input" id="f-min" type="number" step="0.01" placeholder="Preço mín." value="${esc(filtro.min)}" style="width:120px">
          <input class="input" id="f-max" type="number" step="0.01" placeholder="Preço máx." value="${esc(filtro.max)}" style="width:120px">
          <input class="input" id="f-de" type="date" value="${esc(filtro.de)}" title="Entrada de">
          <input class="input" id="f-ate" type="date" value="${esc(filtro.ate)}" title="Entrada até">
          <button class="btn btn-sm btn-ghost" id="f-limpar">Limpar filtros</button>
        </div>
      </div>
      <div class="toolbar" style="border-bottom:1px solid var(--border); justify-content:space-between">
        <span class="hint" id="resumo-estoque"></span>
      </div>
      <div class="table-wrap">
        <table class="table t-pecas">
          <thead><tr>
            <th></th><th>Peça</th><th>Categoria</th><th>Condição</th>
            <th class="num">Qtde</th><th class="num">Compra</th><th class="num">Venda</th><th>Local</th><th></th>
          </tr></thead>
          <tbody id="tb-pecas"></tbody>
        </table>
      </div>
    </div>`;

  const campos = ['q', 'cat', 'cond', 'marca', 'disp', 'min', 'max', 'de', 'ate'];
  campos.forEach((c) => {
    const el = $('#f-' + c);
    if (!el) return;
    el.addEventListener('input', () => { filtro[c] = el.value; pintarPecas(); });
  });
  $('#f-limpar').addEventListener('click', () => {
    filtro = { q: '', cat: '', cond: '', marca: '', disp: '', min: '', max: '', de: '', ate: '' };
    telaEstoque(alvo);
  });
  const btnNova = $('#btn-nova');
  if (btnNova) btnNova.addEventListener('click', () => abrirFormPeca(null));

  pintarPecas();
}

function pecasFiltradas() {
  const q = filtro.q.trim().toLowerCase();
  return pecas.filter((p) => {
    if (q) {
      const txt = [p.nome, p.codigo, p.marca, p.modelo, p.categoria, p.subcategoria, p.local].join(' ').toLowerCase();
      if (!txt.includes(q)) return false;
    }
    if (filtro.cat && p.categoria !== filtro.cat) return false;
    if (filtro.cond && p.condicao !== filtro.cond) return false;
    if (filtro.marca && p.marca !== filtro.marca) return false;
    if (filtro.disp === 'sim' && !(p.quantidade > 0)) return false;
    if (filtro.disp === 'nao' && p.quantidade > 0) return false;
    if (filtro.min !== '' && Number(p.preco_venda) < Number(filtro.min)) return false;
    if (filtro.max !== '' && Number(p.preco_venda) > Number(filtro.max)) return false;
    if (filtro.de && String(p.criado_em).slice(0, 10) < filtro.de) return false;
    if (filtro.ate && String(p.criado_em).slice(0, 10) > filtro.ate) return false;
    return true;
  });
}

function pintarPecas() {
  const tb = $('#tb-pecas');
  if (!tb) return;
  const lista = pecasFiltradas();
  const gestor = ehGestor();
  const totalEstoque = lista.reduce((s, p) => s + n(p.preco_venda) * n(p.quantidade), 0);
  $('#resumo-estoque').textContent = `${lista.length} peça(s) · valor de venda em estoque: ${brl(totalEstoque)}`;

  if (!lista.length) {
    tb.innerHTML = `<tr><td colspan="9"><div class="empty"><strong>Nenhuma peça encontrada</strong>Ajuste os filtros ou cadastre uma peça nova.</div></td></tr>`;
    return;
  }
  tb.innerHTML = lista.map((p) => `
    <tr>
      <td style="width:56px">${p.foto_url
        ? `<img class="thumb" src="${esc(p.foto_url)}" alt="" loading="lazy">`
        : `<div class="thumb-ph">🔩</div>`}</td>
      <td><div class="cell-main">${esc(p.nome)}</div><div class="cell-sub">${esc(p.codigo || 'sem código')}${p.marca ? ' · ' + esc(p.marca) : ''}${p.modelo ? ' · ' + esc(p.modelo) : ''}</div></td>
      <td>${esc(p.categoria || '—')}${p.subcategoria ? `<div class="cell-sub">${esc(p.subcategoria)}</div>` : ''}</td>
      <td><span class="badge ${p.condicao === 'nova' ? 'badge-ok' : p.condicao === 'seminova' ? 'badge-info' : 'badge-warn'}">${esc(COND_ROTULO[p.condicao] || p.condicao)}</span></td>
      <td class="num">${p.quantidade > 0 ? `<span class="badge badge-ok">${p.quantidade}</span>` : `<span class="badge badge-danger">0</span>`}</td>
      <td class="num">${brl(p.preco_compra)}</td>
      <td class="num"><b>${brl(p.preco_venda)}</b></td>
      <td>${esc(p.local || '—')}</td>
      <td class="nowrap">
        <div class="row-actions">
          <button class="btn btn-sm" data-ver="${p.id}">Ver</button>
          ${gestor ? `<button class="btn btn-sm" data-editar="${p.id}">Editar</button>` : `<button class="btn btn-sm" data-solicitar="${p.id}">Solicitar</button>`}
        </div>
      </td>
    </tr>`).join('');

  $$('[data-ver]', tb).forEach((b) => b.addEventListener('click', () => abrirDetalhePeca(b.dataset.ver)));
  $$('[data-editar]', tb).forEach((b) => b.addEventListener('click', () => abrirFormPeca(pecas.find((p) => p.id === b.dataset.editar))));
  $$('[data-solicitar]', tb).forEach((b) => b.addEventListener('click', () => abrirSolicitacao(b.dataset.solicitar)));
}

async function abrirDetalhePeca(id) {
  const p = pecas.find((x) => x.id === id);
  if (!p) return;
  const gestor = ehGestor();
  abrirModal({
    titulo: p.nome,
    largura: 'modal-lg',
    corpo: `
      ${p.foto_url ? `<img class="foto-preview" src="${esc(p.foto_url)}" alt="Foto da peça">` : ''}
      <dl class="detail-list">
        ${itemDetalhe('Código', p.codigo)}
        ${itemDetalhe('Categoria', [p.categoria, p.subcategoria].filter(Boolean).join(' › '))}
        ${itemDetalhe('Marca / modelo', [p.marca, p.modelo].filter(Boolean).join(' · '))}
        ${itemDetalhe('Condição', COND_ROTULO[p.condicao] || p.condicao)}
        ${itemDetalhe('Conservação', p.conservacao)}
        ${itemDetalhe('Quantidade', p.quantidade)}
        ${itemDetalhe('Preço de compra', brl(p.preco_compra))}
        ${itemDetalhe('Preço de venda', brl(p.preco_venda))}
        ${itemDetalhe('Localização', p.local)}
        ${itemDetalhe('Entrada', dataHora(p.criado_em))}
        ${itemDetalhe('Última alteração', dataHora(p.atualizado_em))}
      </dl>
      ${p.observacoes ? `<div><div class="hint">Observações</div><p style="margin:4px 0 0">${esc(p.observacoes)}</p></div>` : ''}
      ${p.avarias ? `<div><div class="hint">Avarias / defeitos</div><p style="margin:4px 0 0; color:var(--danger)">${esc(p.avarias)}</p></div>` : ''}
      <div>
        <div class="hint" style="margin-bottom:6px">Histórico desta peça</div>
        <div class="table-wrap"><table class="table"><tbody id="tb-hist-peca"><tr><td class="hint">Carregando...</td></tr></tbody></table></div>
      </div>`,
    rodape: `${gestor
      ? `<button class="btn btn-danger" id="d-excluir">Excluir</button><button class="btn" id="d-solicitar">Solicitar</button><button class="btn btn-primary" id="d-editar">Editar</button>`
      : `<button class="btn btn-primary" id="d-solicitar">Solicitar atualização</button>`}`,
  });

  if (gestor) {
    $('#d-editar').addEventListener('click', () => { fecharModal(); abrirFormPeca(p); });
    $('#d-excluir').addEventListener('click', () => excluirPeca(p));
  }
  $('#d-solicitar').addEventListener('click', () => { fecharModal(); abrirSolicitacao(p.id); });

  const { data } = await sb.from('movimentacoes').select('*').eq('peca_id', id).order('criado_em', { ascending: false }).limit(60);
  const tb = $('#tb-hist-peca');
  if (!tb) return;
  if (!data || !data.length) {
    tb.innerHTML = `<tr><td class="hint">Sem movimentações registradas.</td></tr>`;
  } else {
    tb.innerHTML = data.map((m) => `
      <tr>
        <td class="nowrap">${dataHora(m.criado_em)}</td>
        <td><span class="badge">${esc(ACAO_ROTULO[m.acao] || m.acao)}</span></td>
        <td>${m.campo ? `${esc(m.campo)}: ${esc(m.valor_anterior || '—')} → <b>${esc(m.valor_novo || '—')}</b>` : esc(m.motivo || '')}</td>
        <td class="cell-sub">${esc(m.usuario_nome || m.usuario_email || '')}</td>
      </tr>`).join('');
  }
}

function itemDetalhe(rotulo, valor) {
  return `<div class="detail-item"><dt>${esc(rotulo)}</dt><dd>${valor === null || valor === undefined || valor === '' ? '—' : esc(valor)}</dd></div>`;
}

function abrirFormPeca(peca) {
  const ed = !!peca;
  const p = peca || {};
  abrirModal({
    titulo: ed ? 'Editar peça' : 'Nova peça',
    largura: 'modal-lg',
    corpo: `
      <form id="form-peca" class="form-grid">
        <div class="field"><label>Nome da peça *</label><input class="input" id="p-nome" required value="${esc(p.nome || '')}"></div>
        <div class="field"><label>Código / SKU</label><input class="input" id="p-codigo" value="${esc(p.codigo || '')}"></div>
        <div class="field"><label>Categoria</label><input class="input" id="p-categoria" list="lista-cat" value="${esc(p.categoria || '')}">
          <datalist id="lista-cat">${opcoesCategorias().map((c) => `<option value="${esc(c)}">`).join('')}</datalist></div>
        <div class="field"><label>Subcategoria</label><input class="input" id="p-subcategoria" value="${esc(p.subcategoria || '')}"></div>
        <div class="field"><label>Marca</label><input class="input" id="p-marca" list="lista-marca" value="${esc(p.marca || '')}">
          <datalist id="lista-marca">${opcoesMarcas().map((c) => `<option value="${esc(c)}">`).join('')}</datalist></div>
        <div class="field"><label>Modelo / veículo compatível</label><input class="input" id="p-modelo" value="${esc(p.modelo || '')}"></div>
        <div class="field"><label>Condição</label>
          <select class="select" id="p-condicao">
            <option value="nova" ${p.condicao === 'nova' ? 'selected' : ''}>Nova</option>
            <option value="seminova" ${p.condicao === 'seminova' ? 'selected' : ''}>Seminova</option>
            <option value="usada" ${!p.condicao || p.condicao === 'usada' ? 'selected' : ''}>Usada</option>
          </select></div>
        <div class="field"><label>Quantidade</label><input class="input" id="p-quantidade" type="number" min="0" step="1" value="${p.quantidade ?? 0}"></div>
        <div class="field"><label>Preço de compra (R$)</label><input class="input" id="p-preco_compra" type="number" min="0" step="0.01" value="${p.preco_compra ?? 0}"></div>
        <div class="field"><label>Preço de venda (R$)</label><input class="input" id="p-preco_venda" type="number" min="0" step="0.01" value="${p.preco_venda ?? 0}"></div>
        <div class="field"><label>Localização no estoque</label><input class="input" id="p-local" placeholder="Ex.: Corredor 2 · Prateleira B" value="${esc(p.local || '')}"></div>
        <div class="field"><label>Estado de conservação</label>
          <select class="select" id="p-conservacao">
            ${['', 'Ótimo', 'Bom', 'Regular', 'Ruim'].map((v) => `<option value="${v}" ${p.conservacao === v ? 'selected' : ''}>${v || '—'}</option>`).join('')}
          </select></div>
        <div class="field span-2"><label>Observações</label><textarea class="input" id="p-observacoes">${esc(p.observacoes || '')}</textarea></div>
        <div class="field span-2"><label>Avarias / defeitos</label><textarea class="input" id="p-avarias">${esc(p.avarias || '')}</textarea></div>
        <div class="field span-2"><label>Foto da peça (opcional)</label>
          <input class="input" id="p-foto" type="file" accept="image/*">
          <span class="hint">${p.foto_url ? 'Já existe uma foto. Escolha outra para substituir.' : 'Envie uma foto do arquivo ou cole um endereço de imagem abaixo.'}</span>
          <input class="input" id="p-foto_url" placeholder="https://... (opcional)" value="${esc(p.foto_url || '')}"></div>
        ${ed ? `<div class="field span-2"><label>Motivo da alteração ${'(obrigatório se mudar preço ou quantidade)'}</label>
          <input class="input" id="p-motivo" placeholder="Ex.: preço atualizado conforme tabela do fornecedor"></div>` : ''}
      </form>`,
    rodape: `<button class="btn btn-ghost" id="p-cancelar">Cancelar</button>
             <button class="btn btn-primary" type="submit" form="form-peca">${ed ? 'Salvar alterações' : 'Cadastrar peça'}</button>`,
  });
  $('#p-cancelar').addEventListener('click', fecharModal);
  $('#form-peca').addEventListener('submit', (e) => { e.preventDefault(); salvarPeca(peca); });
}

async function salvarPeca(peca) {
  const novo = {
    nome: $('#p-nome').value.trim(),
    codigo: $('#p-codigo').value.trim(),
    categoria: $('#p-categoria').value.trim(),
    subcategoria: $('#p-subcategoria').value.trim(),
    marca: $('#p-marca').value.trim(),
    modelo: $('#p-modelo').value.trim(),
    condicao: $('#p-condicao').value,
    quantidade: parseInt($('#p-quantidade').value || '0', 10),
    preco_compra: n($('#p-preco_compra').value),
    preco_venda: n($('#p-preco_venda').value),
    local: $('#p-local').value.trim(),
    conservacao: $('#p-conservacao').value,
    observacoes: $('#p-observacoes').value.trim(),
    avarias: $('#p-avarias').value.trim(),
    foto_url: $('#p-foto_url').value.trim() || null,
  };
  if (!novo.nome) { toast('Informe o nome da peça.', 'err'); return; }
  if (isNaN(novo.quantidade) || novo.quantidade < 0) { toast('Quantidade inválida.', 'err'); return; }

  const arquivo = $('#p-foto')?.files?.[0];
  if (arquivo) {
    try {
      toast('Enviando foto...');
      novo.foto_url = await subirFoto(arquivo);
    } catch (err) {
      toast('Falha no upload da foto: ' + msgErro(err), 'err');
      return;
    }
  }

  try {
    if (!peca) {
      const { data, error } = await sb.from('pecas').insert({
        ...novo, ativo: true, criado_por: sessao.user.id, atualizado_em: new Date().toISOString(),
      }).select().single();
      if (error) throw error;
      await registrarMov([{
        peca_id: data.id, peca_nome: data.nome, acao: 'criacao', motivo: 'Cadastro inicial da peça',
        campo: 'quantidade', valor_anterior: '0', valor_novo: String(data.quantidade),
      }]);
      toast('Peça cadastrada.', 'ok');
    } else {
      const alteracoes = [];
      CAMPOS_PECA.forEach(([campo, rotulo]) => {
        const antes = peca[campo] ?? '';
        const depois = novo[campo] ?? '';
        const iguais = String(antes) === String(depois) || (n(antes) === n(depois) && ['preco_compra', 'preco_venda', 'quantidade'].includes(campo));
        if (!iguais) alteracoes.push({ campo: rotulo.toLowerCase(), valor_anterior: String(antes), valor_novo: String(depois), interno: campo });
      });
      if ((novaFoto(peca.foto_url, novo.foto_url))) {
        alteracoes.push({ campo: 'foto', valor_anterior: peca.foto_url || '—', valor_novo: novo.foto_url || '—', interno: 'foto_url' });
      }
      const mudouValor = alteracoes.some((a) => ['preco_compra', 'preco_venda', 'quantidade'].includes(a.interno));
      const motivo = ($('#p-motivo')?.value || '').trim();
      if (mudouValor && !motivo) {
        toast('Informe o motivo para alterar preço ou quantidade.', 'err');
        $('#p-motivo')?.focus();
        return;
      }
      if (!alteracoes.length) { toast('Nada foi alterado.'); fecharModal(); return; }

      const { error } = await sb.from('pecas').update({ ...novo, atualizado_em: new Date().toISOString() }).eq('id', peca.id);
      if (error) throw error;
      for (const a of alteracoes) delete a.interno;
      await registrarMov(alteracoes.map((a) => ({
        peca_id: peca.id, peca_nome: novo.nome, acao: 'atualizacao',
        campo: a.campo, valor_anterior: a.valor_anterior, valor_novo: a.valor_novo,
        motivo: motivo || 'Atualização de cadastro',
      })));
      toast('Peça atualizada.', 'ok');
    }
    fecharModal();
    await carregarPecas();
    if (tela === 'estoque') renderTela();
  } catch (err) {
    toast(msgErro(err), 'err');
  }
}

function novaFoto(antes, depois) { return (antes || '') !== (depois || ''); }

async function subirFoto(arquivo) {
  if (arquivo.size > 5 * 1024 * 1024) throw new Error('A foto precisa ter até 5 MB.');
  const ext = (arquivo.name.split('.').pop() || 'jpg').toLowerCase();
  const caminho = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await sb.storage.from('fotos').upload(caminho, arquivo, { upsert: false, contentType: arquivo.type });
  if (error) throw error;
  const { data } = sb.storage.from('fotos').getPublicUrl(caminho);
  return data.publicUrl;
}

async function excluirPeca(p) {
  abrirModal({
    titulo: 'Excluir peça',
    corpo: `
      <p style="margin:0">A peça <b>${esc(p.nome)}</b> vai sair da lista do estoque. O histórico continua guardado.</p>
      <div class="field"><label>Motivo da exclusão *</label><input class="input" id="ex-motivo" placeholder="Ex.: peça vendida / cadastro duplicado"></div>`,
    rodape: `<button class="btn btn-ghost" id="ex-cancelar">Cancelar</button>
             <button class="btn btn-danger" id="ex-confirmar">Excluir</button>`,
  });
  $('#ex-cancelar').addEventListener('click', fecharModal);
  $('#ex-confirmar').addEventListener('click', async () => {
    const motivo = $('#ex-motivo').value.trim();
    if (!motivo) { toast('Informe o motivo da exclusão.', 'err'); return; }
    try {
      const { error } = await sb.from('pecas').update({ ativo: false, atualizado_em: new Date().toISOString() }).eq('id', p.id);
      if (error) throw error;
      await registrarMov([{
        peca_id: p.id, peca_nome: p.nome, acao: 'exclusao',
        campo: 'status', valor_anterior: 'ativo', valor_novo: 'excluído', motivo,
      }]);
      toast('Peça excluída.', 'ok');
      fecharModal();
      await carregarPecas();
      renderTela();
    } catch (err) { toast(msgErro(err), 'err'); }
  });
}

/* ------------------------------------------------------------------ */
/*  HISTÓRICO DE MOVIMENTAÇÕES                                        */
/* ------------------------------------------------------------------ */
async function telaMovimentacoes(alvo) {
  await carregarMovs();
  const acoes = ['criacao', 'atualizacao', 'exclusao', 'venda', 'aprovacao', 'recusa', 'financeiro'];
  alvo.innerHTML = `
    ${cabecalho('Histórico', 'Quem alterou, o que mudou, quando e por quê.')}
    <div class="card">
      <div class="toolbar">
        <input class="input search" id="m-q" placeholder="Buscar por peça, usuário ou motivo..." value="${esc(movFiltro.q)}">
        <select class="select" id="m-acao">
          <option value="">Todas as ações</option>
          ${acoes.map((a) => `<option value="${a}" ${movFiltro.acao === a ? 'selected' : ''}>${esc(ACAO_ROTULO[a] || a)}</option>`).join('')}
        </select>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Data e hora</th><th>Peça / item</th><th>Ação</th><th>O que mudou</th><th>Motivo</th><th>Quem fez</th></tr></thead>
          <tbody id="tb-movs"></tbody>
        </table>
      </div>
    </div>`;

  $('#m-q').addEventListener('input', (e) => { movFiltro.q = e.target.value; pintarMovs(); });
  $('#m-acao').addEventListener('change', (e) => { movFiltro.acao = e.target.value; pintarMovs(); });
  pintarMovs();
}

function pintarMovs() {
  const tb = $('#tb-movs');
  if (!tb) return;
  const q = movFiltro.q.trim().toLowerCase();
  const lista = movs.filter((m) => {
    if (movFiltro.acao && m.acao !== movFiltro.acao) return false;
    if (q) {
      const txt = [m.peca_nome, m.usuario_nome, m.usuario_email, m.motivo, m.campo, m.valor_anterior, m.valor_novo].join(' ').toLowerCase();
      if (!txt.includes(q)) return false;
    }
    return true;
  });
  if (!lista.length) {
    tb.innerHTML = `<tr><td colspan="6"><div class="empty"><strong>Nenhuma movimentação</strong>As alterações aparecem aqui conforme o uso do sistema.</div></td></tr>`;
    return;
  }
  tb.innerHTML = lista.slice(0, 300).map((m) => `
    <tr>
      <td class="nowrap">${dataHora(m.criado_em)}</td>
      <td><div class="cell-main">${esc(m.peca_nome || '—')}</div></td>
      <td><span class="badge ${badgeAcao(m.acao)}">${esc(ACAO_ROTULO[m.acao] || m.acao)}</span></td>
      <td>${m.campo ? `<span class="cell-sub">${esc(m.campo)}</span><br>${esc(m.valor_anterior || '—')} → <b>${esc(m.valor_novo || '—')}</b>` : '—'}</td>
      <td class="cell-sub">${esc(m.motivo || '—')}</td>
      <td class="cell-sub">${esc(m.usuario_nome || m.usuario_email || '—')}</td>
    </tr>`).join('');
  if (lista.length > 300) {
    tb.innerHTML += `<tr><td colspan="6" class="hint">Mostrando as 300 movimentações mais recentes de ${lista.length}.</td></tr>`;
  }
}

function badgeAcao(acao) {
  if (acao === 'exclusao' || acao === 'recusa') return 'badge-danger';
  if (acao === 'criacao' || acao === 'aprovacao') return 'badge-ok';
  if (acao === 'venda') return 'badge-accent';
  if (acao === 'financeiro') return 'badge-info';
  return '';
}

/* ------------------------------------------------------------------ */
/*  SOLICITAÇÕES                                                       */
/* ------------------------------------------------------------------ */
async function telaSolicitacoes(alvo) {
  await carregarSols();
  const gestor = ehGestor();
  const pendentes = sols.filter((s) => s.status === 'pendente').length;

  alvo.innerHTML = `
    ${cabecalho('Solicitações',
      gestor ? 'Pedidos de atualização feitos pelos funcionários.' : 'Peça ao administrador uma correção ou atualização.',
      `<button class="btn btn-primary" id="btn-nova-sol">+ Nova solicitação</button>`)}
    <div class="card">
      <div class="toolbar">
        <div class="seg" id="seg-sol">
          ${['todas', 'pendente', 'aprovada', 'recusada'].map((s) => `<button data-sol="${s}" class="${solFiltro === s ? 'active' : ''}">${s === 'todas' ? 'Todas' : s === 'pendente' ? 'Pendentes' : s === 'aprovada' ? 'Aprovadas' : 'Recusadas'}${s === 'pendente' && pendentes ? ` (${pendentes})` : ''}</button>`).join('')}
        </div>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Quando</th><th>Peça</th><th>Pedido</th><th>Quem pediu</th><th>Status</th><th></th></tr></thead>
          <tbody id="tb-sols"></tbody>
        </table>
      </div>
    </div>`;

  $('#seg-sol').addEventListener('click', (e) => {
    const b = e.target.closest('[data-sol]');
    if (!b) return;
    solFiltro = b.dataset.sol;
    $$('#seg-sol button').forEach((x) => x.classList.toggle('active', x.dataset.sol === solFiltro));
    pintarSols();
  });
  $('#btn-nova-sol').addEventListener('click', () => abrirSolicitacao(null));
  pintarSols();
}

function pintarSols() {
  const tb = $('#tb-sols');
  if (!tb) return;
  const gestor = ehGestor();
  const lista = sols.filter((s) => solFiltro === 'todas' || s.status === solFiltro);
  if (!lista.length) {
    tb.innerHTML = `<tr><td colspan="6"><div class="empty"><strong>Nenhuma solicitação</strong>Use o botão “Nova solicitação” para pedir uma correção.</div></td></tr>`;
    return;
  }
  tb.innerHTML = lista.map((s) => `
    <tr>
      <td class="nowrap">${dataHora(s.criado_em)}</td>
      <td><div class="cell-main">${esc(s.peca_nome || '—')}</div></td>
      <td style="max-width:320px">
        <div>${esc(s.mensagem)}</div>
        ${(s.preco_sugerido !== null || s.qtd_sugerida !== null)
          ? `<div class="cell-sub">Sugerido: ${s.preco_sugerido !== null ? 'preço ' + brl(s.preco_sugerido) : ''} ${s.qtd_sugerida !== null ? '· qtde ' + s.qtd_sugerida : ''}</div>` : ''}
        ${s.resposta ? `<div class="cell-sub">Resposta: ${esc(s.resposta)}</div>` : ''}
      </td>
      <td class="cell-sub">${esc(s.usuario_nome || s.usuario_email || '')}</td>
      <td><span class="badge ${s.status === 'pendente' ? 'badge-warn' : s.status === 'aprovada' ? 'badge-ok' : 'badge-danger'}">${s.status === 'pendente' ? 'Pendente' : s.status === 'aprovada' ? 'Aprovada' : 'Recusada'}</span></td>
      <td class="nowrap">${gestor && s.status === 'pendente'
        ? `<div class="row-actions"><button class="btn btn-sm" data-recusar="${s.id}">Recusar</button><button class="btn btn-sm btn-primary" data-aprovar="${s.id}">Aprovar</button></div>` : ''}</td>
    </tr>`).join('');

  $$('[data-aprovar]', tb).forEach((b) => b.addEventListener('click', () => aprovarSolicitacao(b.dataset.aprovar)));
  $$('[data-recusar]', tb).forEach((b) => b.addEventListener('click', () => recusarSolicitacao(b.dataset.recusar)));
}

async function abrirSolicitacao(pecaId) {
  if (!pecas.length) await carregarPecas();
  const p = pecaId ? pecas.find((x) => x.id === pecaId) : null;
  abrirModal({
    titulo: 'Nova solicitação',
    corpo: `
      <form id="form-sol" class="grid">
        <div class="field"><label>Peça</label>
          <select class="select" id="s-peca" required>
            <option value="">Selecione...</option>
            ${pecas.map((x) => `<option value="${x.id}" ${p && p.id === x.id ? 'selected' : ''}>${esc(x.nome)}${x.codigo ? ' · ' + esc(x.codigo) : ''}</option>`).join('')}
          </select></div>
        <div class="field"><label>O que precisa ser corrigido / atualizado? *</label>
          <textarea class="input" id="s-msg" required placeholder="Ex.: quantidade física é 3, não 2"></textarea></div>
        <div class="form-grid">
          <div class="field"><label>Preço de venda sugerido (opcional)</label><input class="input" id="s-preco" type="number" step="0.01" min="0"></div>
          <div class="field"><label>Quantidade sugerida (opcional)</label><input class="input" id="s-qtd" type="number" step="1" min="0"></div>
        </div>
      </form>`,
    rodape: `<button class="btn btn-ghost" id="s-cancelar">Cancelar</button>
             <button class="btn btn-primary" type="submit" form="form-sol">Enviar solicitação</button>`,
  });
  $('#s-cancelar').addEventListener('click', fecharModal);
  $('#form-sol').addEventListener('submit', async (e) => {
    e.preventDefault();
    const pecaSel = pecas.find((x) => x.id === $('#s-peca').value);
    const msg = $('#s-msg').value.trim();
    if (!pecaSel || !msg) { toast('Escolha a peça e escreva o pedido.', 'err'); return; }
    const preco = $('#s-preco').value === '' ? null : n($('#s-preco').value);
    const qtd = $('#s-qtd').value === '' ? null : parseInt($('#s-qtd').value, 10);
    try {
      const { error } = await sb.from('solicitacoes').insert({
        peca_id: pecaSel.id, peca_nome: pecaSel.nome,
        usuario_id: sessao.user.id, usuario_email: sessao.user.email, usuario_nome: perfil.nome || '',
        mensagem: msg, preco_sugerido: preco, qtd_sugerida: qtd, status: 'pendente',
      });
      if (error) throw error;
      toast('Solicitação enviada ao administrador.', 'ok');
      fecharModal();
      await carregarSols();
      solFiltro = 'todas';
      renderTela();
    } catch (err) { toast(msgErro(err), 'err'); }
  });
}

async function aprovarSolicitacao(id) {
  const s = sols.find((x) => x.id === id);
  if (!s) return;
  try {
    const temSugestao = s.preco_sugerido !== null || s.qtd_sugerida !== null;
    if (temSugestao && s.peca_id) {
      const { data: p, error: e1 } = await sb.from('pecas').select('*').eq('id', s.peca_id).maybeSingle();
      if (e1) throw e1;
      if (p) {
        const antes = [], depois = [];
        const upd = { atualizado_em: new Date().toISOString() };
        if (s.preco_sugerido !== null && Number(s.preco_sugerido) !== Number(p.preco_venda)) {
          upd.preco_venda = Number(s.preco_sugerido);
          antes.push(`preço de venda: ${brl(p.preco_venda)}`); depois.push(`preço de venda: ${brl(s.preco_sugerido)}`);
        }
        if (s.qtd_sugerida !== null && parseInt(s.qtd_sugerida, 10) !== p.quantidade) {
          upd.quantidade = parseInt(s.qtd_sugerida, 10);
          antes.push(`quantidade: ${p.quantidade}`); depois.push(`quantidade: ${s.qtd_sugerida}`);
        }
        if (antes.length) {
          const { error: e2 } = await sb.from('pecas').update(upd).eq('id', p.id);
          if (e2) throw e2;
          await registrarMov([{
            peca_id: p.id, peca_nome: p.nome, acao: 'aprovacao',
            campo: 'solicitação do funcionário',
            valor_anterior: antes.join(' · '), valor_novo: depois.join(' · '),
            motivo: s.mensagem,
          }]);
        }
      }
    }
    const { error } = await sb.from('solicitacoes').update({
      status: 'aprovada', revisado_por: sessao.user.id, revisado_em: new Date().toISOString(),
      resposta: 'Aprovada pelo administrador.',
    }).eq('id', id);
    if (error) throw error;
    toast('Solicitação aprovada.', 'ok');
    await carregarSols(); await carregarPecas();
    renderTela();
  } catch (err) { toast(msgErro(err), 'err'); }
}

function recusarSolicitacao(id) {
  abrirModal({
    titulo: 'Recusar solicitação',
    corpo: `<div class="field"><label>Motivo (opcional)</label><input class="input" id="r-motivo" placeholder="Ex.: já corrigido / informação confere"></div>`,
    rodape: `<button class="btn btn-ghost" id="r-cancelar">Cancelar</button><button class="btn btn-danger" id="r-confirmar">Recusar</button>`,
  });
  $('#r-cancelar').addEventListener('click', fecharModal);
  $('#r-confirmar').addEventListener('click', async () => {
    const resposta = $('#r-motivo').value.trim() || 'Recusada pelo administrador.';
    try {
      const { error } = await sb.from('solicitacoes').update({
        status: 'recusada',
        revisado_por: sessao.user.id, revisado_em: new Date().toISOString(), resposta,
      }).eq('id', id);
      if (error) throw error;
      toast('Solicitação recusada.');
      fecharModal();
      await carregarSols();
      renderTela();
    } catch (err) { toast(msgErro(err), 'err'); }
  });
}

/* ------------------------------------------------------------------ */
/*  FINANCEIRO                                                         */
/* ------------------------------------------------------------------ */
function iniciarPeriodoPreset(preset) {
  const hj = new Date();
  const y = hj.getFullYear(), m = hj.getMonth();
  const iso = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const fimMes = (yy, mm) => iso(new Date(yy, mm + 1, 0));
  if (preset === '7d') { const d = new Date(hj); d.setDate(d.getDate() - 6); return { de: iso(d), ate: iso(hj) }; }
  if (preset === 'mes') return { de: `${y}-${pad2(m + 1)}-01`, ate: fimMes(y, m) };
  if (preset === 'mespassado') { const d = new Date(y, m - 1, 1); return { de: `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-01`, ate: fimMes(d.getFullYear(), d.getMonth()) }; }
  if (preset === 'ano') return { de: `${y}-01-01`, ate: `${y}-12-31` };
  return { de: '', ate: '' };
}

function finPeriodo() {
  return fin.filter((t) => (!finFiltro.de || t.data >= finFiltro.de) && (!finFiltro.ate || t.data <= finFiltro.ate));
}

function resumoFinanceiro(linhas) {
  const soma = (pred) => linhas.filter(pred).reduce((s, t) => s + Number(t.valor || 0), 0);
  const vendas = soma((t) => t.tipo === 'entrada' && t.categoria === 'venda');
  const outrasEntradas = soma((t) => t.tipo === 'entrada' && t.categoria !== 'venda');
  const devolucoes = soma((t) => t.categoria === 'devolucao');
  const compras = soma((t) => t.categoria === 'compra');
  const despesas = soma((t) => t.categoria === 'despesa');
  const salarios = soma((t) => t.categoria === 'salario');
  const investimentos = soma((t) => t.categoria === 'investimento');
  const outrasSaidas = soma((t) => t.tipo === 'saida' && t.categoria === 'outros');
  const entradas = soma((t) => t.tipo === 'entrada');
  const saidas = soma((t) => t.tipo === 'saida');
  const faturamentoBruto = vendas;
  const faturamentoLiquido = faturamentoBruto - devolucoes;
  const lucroBruto = faturamentoLiquido - compras;
  const lucroLiquido = lucroBruto - despesas - salarios - investimentos - outrasSaidas + outrasEntradas;
  return {
    vendas, outrasEntradas, devolucoes, compras, despesas, salarios, investimentos, outrasSaidas,
    entradas, saidas, faturamentoBruto, faturamentoLiquido, lucroBruto, lucroLiquido,
    fluxoCaixa: entradas - saidas,
  };
}

async function telaFinanceiro(alvo) {
  if (!ehGestor()) { alvo.innerHTML = `<div class="card card-pad"><h3>Acesso restrito</h3></div>`; return; }
  if (!finFiltro.de && !finFiltro.ate && finFiltro.preset) {
    const p = iniciarPeriodoPreset(finFiltro.preset);
    finFiltro.de = p.de; finFiltro.ate = p.ate;
  }
  await carregarFin();
  await carregarPerfis();
  const r = resumoFinanceiro(finPeriodo());

  const kpis = [
    { l: 'Faturamento bruto', v: r.faturamentoBruto, h: 'Vendas registradas' },
    { l: 'Devoluções', v: r.devolucoes, h: 'Dinheiro devolvido a clientes', neg: r.devolucoes > 0 },
    { l: 'Faturamento líquido', v: r.faturamentoLiquido, h: 'Bruto − devoluções' },
    { l: 'Custo das peças', v: r.compras, h: 'Compras de peças no período' },
    { l: 'Despesas', v: r.despesas, h: 'Gastos operacionais' },
    { l: 'Salários', v: r.salarios, h: 'Pagamentos de funcionários' },
    { l: 'Investimentos', v: r.investimentos, h: 'Aplicações e melhorias' },
    { l: 'Lucro bruto', v: r.lucroBruto, h: 'Líquido − custo das peças', cls: r.lucroBruto >= 0 ? 'pos' : 'neg' },
    { l: 'Lucro líquido', v: r.lucroLiquido, h: 'Bruto − despesas, salários e investimentos', cls: r.lucroLiquido >= 0 ? 'pos' : 'neg' },
    { l: 'Fluxo de caixa', v: r.fluxoCaixa, h: `Entradas ${brl(r.entradas)} · Saídas ${brl(r.saidas)}`, cls: r.fluxoCaixa >= 0 ? 'pos' : 'neg' },
  ];

  alvo.innerHTML = `
    ${cabecalho('Financeiro', 'Painel exclusivo do administrador e do gerente.',
      `<button class="btn" id="fin-png">Exportar PNG</button>
       <button class="btn" id="fin-pdf">Exportar PDF</button>
       <button class="btn" id="fin-venda">Registrar venda</button>
       <button class="btn btn-primary" id="fin-novo">+ Novo lançamento</button>`)}

    <div class="card card-pad" style="margin-bottom:14px">
      <div style="display:flex; flex-wrap:wrap; gap:8px; align-items:center; justify-content:space-between">
        <div class="seg" id="seg-periodo">
          ${[['7d', '7 dias'], ['mes', 'Este mês'], ['mespassado', 'Mês passado'], ['ano', 'Este ano'], ['tudo', 'Tudo']].map(([v, rot]) => `<button data-periodo="${v}" class="${finFiltro.preset === v ? 'active' : ''}">${rot}</button>`).join('')}
        </div>
        <div style="display:flex; gap:8px; align-items:center">
          <input class="input" type="date" id="fin-de" value="${esc(finFiltro.de)}" style="width:auto">
          <span class="hint">até</span>
          <input class="input" type="date" id="fin-ate" value="${esc(finFiltro.ate)}" style="width:auto">
        </div>
      </div>
    </div>

    <div id="painel-export">
      <div style="display:flex; justify-content:space-between; align-items:baseline; padding:0 4px 8px">
        <b>Autopeças José Elden · Financeiro</b>
        <span class="hint">${finFiltro.de ? dataBR(finFiltro.de) : 'início'} → ${finFiltro.ate ? dataBR(finFiltro.ate) : 'hoje'}</span>
      </div>
      <div class="grid grid-kpi" style="margin-bottom:14px">
        ${kpis.map((k) => `<div class="card kpi ${k.cls || ''}"><div class="k-label">${esc(k.l)}</div><div class="k-value">${brl(k.v)}</div><div class="k-hint">${esc(k.h)}</div></div>`).join('')}
      </div>
      <div class="grid" style="grid-template-columns:repeat(auto-fit, minmax(300px, 1fr)); margin-bottom:14px">
        <div class="card card-pad">
          <div class="hint" style="margin-bottom:8px">💡 Como os lucros são calculados</div>
          <p class="hint" style="margin:0; line-height:1.55">
            <b>Lucro bruto</b> = faturamento líquido (vendas − devoluções) − compras de peças.<br>
            <b>Lucro líquido</b> = lucro bruto − despesas − salários − investimentos − outros.<br>
            <b>Fluxo de caixa</b> = tudo que entrou − tudo que saiu. Receber dinheiro não é necessariamente lucro.
          </p>
        </div>
        <div class="card card-pad">
          <div class="hint" style="margin-bottom:8px">Saídas por categoria no período</div>
          <div id="fin-barras"></div>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="toolbar">
        <input class="input search" id="fin-q" placeholder="Buscar por descrição ou motivo..." value="${esc(finFiltro.q)}">
        <select class="select" id="fin-tipo"><option value="">Entradas e saídas</option><option value="entrada" ${finFiltro.tipo === 'entrada' ? 'selected' : ''}>Entradas</option><option value="saida" ${finFiltro.tipo === 'saida' ? 'selected' : ''}>Saídas</option></select>
        <select class="select" id="fin-cat"><option value="">Todas as categorias</option>${CAT_FIN.map((c) => `<option value="${c.v}" ${finFiltro.cat === c.v ? 'selected' : ''}>${esc(c.r)}</option>`).join('')}</select>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Data</th><th>Descrição</th><th>Categoria</th><th class="num">Valor</th><th></th></tr></thead>
          <tbody id="tb-fin"></tbody>
        </table>
      </div>
    </div>

    <div class="section-title">Pagamentos por funcionário</div>
    <div class="card"><div class="table-wrap">
      <table class="table">
        <thead><tr><th>Funcionário</th><th class="num">Pagamentos</th><th class="num">Total no período</th></tr></thead>
        <tbody id="tb-salarios"></tbody>
      </table>
    </div></div>`;

  // período
  $('#seg-periodo').addEventListener('click', (e) => {
    const b = e.target.closest('[data-periodo]');
    if (!b) return;
    finFiltro.preset = b.dataset.periodo;
    const p = iniciarPeriodoPreset(finFiltro.preset);
    finFiltro.de = p.de; finFiltro.ate = p.ate;
    telaFinanceiro(alvo);
  });
  $('#fin-de').addEventListener('change', (e) => { finFiltro.de = e.target.value; finFiltro.preset = 'personalizado'; telaFinanceiro(alvo); });
  $('#fin-ate').addEventListener('change', (e) => { finFiltro.ate = e.target.value; finFiltro.preset = 'personalizado'; telaFinanceiro(alvo); });
  $('#fin-q').addEventListener('input', (e) => { finFiltro.q = e.target.value; pintarFin(); });
  $('#fin-tipo').addEventListener('change', (e) => { finFiltro.tipo = e.target.value; pintarFin(); });
  $('#fin-cat').addEventListener('change', (e) => { finFiltro.cat = e.target.value; pintarFin(); });

  $('#fin-novo').addEventListener('click', () => abrirFormLancamento(null));
  $('#fin-venda').addEventListener('click', abrirFormVenda);
  $('#fin-png').addEventListener('click', () => exportarPNG($('#painel-export'), 'financeiro-jose-elden'));
  $('#fin-pdf').addEventListener('click', () => exportarPDF($('#painel-export'), 'financeiro-jose-elden'));

  pintarFin();
  pintarSalarios();
  pintarBarrasSaidas(r);
}

function pintarBarrasSaidas(r) {
  const box = $('#fin-barras');
  if (!box) return;
  const itens = [
    ['Compras', r.compras], ['Despesas', r.despesas], ['Salários', r.salarios],
    ['Investimentos', r.investimentos], ['Devoluções', r.devolucoes], ['Outros', r.outrasSaidas],
  ].filter((i) => i[1] > 0);
  const total = itens.reduce((s, i) => s + i[1], 0);
  if (!itens.length) { box.innerHTML = `<div class="hint">Nenhuma saída no período.</div>`; return; }
  box.innerHTML = itens.map(([rot, v]) => `
    <div style="margin-bottom:9px">
      <div style="display:flex; justify-content:space-between; font-size:12.5px"><span>${esc(rot)}</span><b>${brl(v)}</b></div>
      <div style="height:7px; border-radius:99px; background:var(--surface-2); margin-top:4px; overflow:hidden">
        <div style="height:100%; width:${Math.max(2, (v / total) * 100).toFixed(1)}%; background:var(--accent)"></div>
      </div>
    </div>`).join('') + `<div class="hint">Total de saídas: <b>${brl(total)}</b></div>`;
}

function finFiltradas() {
  const q = finFiltro.q.trim().toLowerCase();
  return finPeriodo().filter((t) => {
    if (finFiltro.tipo && t.tipo !== finFiltro.tipo) return false;
    if (finFiltro.cat && t.categoria !== finFiltro.cat) return false;
    if (q) {
      const txt = [t.descricao, t.motivo, CAT_FIN_ROTULO[t.categoria]].join(' ').toLowerCase();
      if (!txt.includes(q)) return false;
    }
    return true;
  });
}

function pintarFin() {
  const tb = $('#tb-fin');
  if (!tb) return;
  const lista = finFiltradas();
  if (!lista.length) {
    tb.innerHTML = `<tr><td colspan="5"><div class="empty"><strong>Nenhum lançamento no período</strong>Registre uma venda ou um lançamento novo.</div></td></tr>`;
    return;
  }
  tb.innerHTML = lista.slice(0, 400).map((t) => `
    <tr>
      <td class="nowrap">${dataBR(t.data)}</td>
      <td><div class="cell-main">${esc(t.descricao || CAT_FIN_ROTULO[t.categoria] || '—')}</div>
        ${t.motivo ? `<div class="cell-sub">${esc(t.motivo)}</div>` : ''}</td>
      <td><span class="badge ${t.tipo === 'entrada' ? 'badge-ok' : 'badge-danger'}">${esc(CAT_FIN_ROTULO[t.categoria] || t.categoria)}</span></td>
      <td class="num" style="color:${t.tipo === 'entrada' ? 'var(--ok)' : 'var(--danger)'}; font-weight:650">${t.tipo === 'entrada' ? '+' : '−'} ${brl(t.valor)}</td>
      <td class="nowrap"><div class="row-actions">
        <button class="btn btn-sm" data-fin-editar="${t.id}">Editar</button>
        <button class="btn btn-sm btn-danger" data-fin-excluir="${t.id}">Excluir</button>
      </div></td>
    </tr>`).join('');

  $$('[data-fin-editar]', tb).forEach((b) => b.addEventListener('click', () => abrirFormLancamento(fin.find((x) => x.id === b.dataset.finEditar))));
  $$('[data-fin-excluir]', tb).forEach((b) => b.addEventListener('click', () => excluirLancamento(fin.find((x) => x.id === b.dataset.finExcluir))));
}

function pintarSalarios() {
  const tb = $('#tb-salarios');
  if (!tb) return;
  const linhas = finPeriodo().filter((t) => t.categoria === 'salario');
  if (!linhas.length) {
    tb.innerHTML = `<tr><td colspan="3"><div class="empty"><strong>Sem salários no período</strong>Os pagamentos lançados como “Salário” aparecem aqui.</div></td></tr>`;
    return;
  }
  const mapa = new Map();
  linhas.forEach((t) => {
    const chave = t.funcionario_id || 'sem-id';
    const nome = (perfis.find((p) => p.id === t.funcionario_id)?.nome) || t.descricao || 'Não identificado';
    const cur = mapa.get(chave) || { nome, qtd: 0, total: 0 };
    cur.qtd += 1; cur.total += Number(t.valor || 0);
    mapa.set(chave, cur);
  });
  tb.innerHTML = [...mapa.values()].map((x) => `
    <tr><td class="cell-main">${esc(x.nome)}</td><td class="num">${x.qtd}</td><td class="num"><b>${brl(x.total)}</b></td></tr>`).join('');
}

function abrirFormLancamento(lanc) {
  const ed = !!lanc;
  const t = lanc || {};
  const catInicial = t.categoria || 'despesa';
  const tipoInicial = t.tipo || (CAT_FIN.find((c) => c.v === catInicial)?.tipo || 'saida');
  const opcoesFunc = perfis.filter((p) => p.papel !== 'pendente');

  abrirModal({
    titulo: ed ? 'Editar lançamento' : 'Novo lançamento',
    corpo: `
      <form id="form-fin" class="form-grid">
        <div class="field"><label>Categoria</label>
          <select class="select" id="l-categoria">
            ${CAT_FIN.map((c) => `<option value="${c.v}" ${catInicial === c.v ? 'selected' : ''}>${esc(c.r)}</option>`).join('')}
          </select></div>
        <div class="field" id="wrap-tipo" style="display:${catInicial === 'outros' ? 'flex' : 'none'}"><label>Tipo</label>
          <select class="select" id="l-tipo">
            <option value="entrada" ${tipoInicial === 'entrada' ? 'selected' : ''}>Entrada</option>
            <option value="saida" ${tipoInicial === 'saida' ? 'selected' : ''}>Saída</option>
          </select></div>
        <div class="field span-2"><label>Descrição</label><input class="input" id="l-descricao" value="${esc(t.descricao || '')}" placeholder="Ex.: venda de farol para Gol / conta de luz"></div>
        <div class="field"><label>Valor (R$) *</label><input class="input" id="l-valor" type="number" step="0.01" min="0" required value="${t.valor ?? ''}"></div>
        <div class="field"><label>Data *</label><input class="input" id="l-data" type="date" required value="${t.data ? t.data.slice(0, 10) : hojeISO()}"></div>
        <div class="field" id="wrap-func" style="display:${catInicial === 'salario' ? 'flex' : 'none'}"><label>Funcionário</label>
          <select class="select" id="l-funcionario">
            <option value="">—</option>
            ${opcoesFunc.map((p) => `<option value="${p.id}" ${t.funcionario_id === p.id ? 'selected' : ''}>${esc(p.nome || p.email)}</option>`).join('')}
          </select></div>
        <div class="field span-2"><label>${ed ? 'Motivo da alteração *' : 'Motivo / observação'}</label>
          <input class="input" id="l-motivo" value="${ed ? '' : esc(t.motivo || '')}" placeholder="${ed ? 'Ex.: valor lançado errado, corrigido conforme nota' : 'Ex.: compra de peças do fornecedor X'}"></div>
      </form>`,
    rodape: `<button class="btn btn-ghost" id="l-cancelar">Cancelar</button>
             <button class="btn btn-primary" type="submit" form="form-fin">${ed ? 'Salvar alterações' : 'Lançar'}</button>`,
  });

  const catSel = $('#l-categoria');
  catSel.addEventListener('change', () => {
    const c = CAT_FIN.find((x) => x.v === catSel.value);
    $('#wrap-tipo').style.display = catSel.value === 'outros' ? 'flex' : 'none';
    $('#wrap-func').style.display = catSel.value === 'salario' ? 'flex' : 'none';
    if (c && c.tipo) $('#l-tipo').value = c.tipo;
  });
  $('#l-cancelar').addEventListener('click', fecharModal);
  $('#form-fin').addEventListener('submit', async (e) => {
    e.preventDefault();
    const categoria = $('#l-categoria').value;
    const def = CAT_FIN.find((x) => x.v === categoria);
    const tipo = def.tipo || $('#l-tipo').value;
    const dados = {
      tipo, categoria,
      descricao: $('#l-descricao').value.trim(),
      valor: n($('#l-valor').value),
      data: $('#l-data').value || hojeISO(),
      funcionario_id: categoria === 'salario' ? ($('#l-funcionario').value || null) : null,
      motivo: $('#l-motivo').value.trim(),
      atualizado_em: new Date().toISOString(),
    };
    if (dados.valor <= 0) { toast('Informe um valor maior que zero.', 'err'); return; }
    try {
      if (!lanc) {
        const { data, error } = await sb.from('financeiro').insert({ ...dados, ativo: true, criado_por: sessao.user.id }).select().single();
        if (error) throw error;
        await registrarMov([{
          peca_nome: `Financeiro · ${CAT_FIN_ROTULO[categoria]}`, acao: 'financeiro',
          campo: 'lançamento', valor_anterior: '—', valor_novo: `${tipo === 'entrada' ? '+' : '−'} ${brl(dados.valor)} em ${dataBR(dados.data)}`,
          motivo: dados.motivo || dados.descricao || 'Novo lançamento',
        }]);
        toast('Lançamento registrado.', 'ok');
      } else {
        if (!dados.motivo) { toast('Informe o motivo da alteração.', 'err'); return; }
        const mudou = ['valor', 'data', 'tipo', 'categoria'].filter((k) => String(lanc[k]) !== String(dados[k]));
        const { error } = await sb.from('financeiro').update(dados).eq('id', lanc.id);
        if (error) throw error;
        await registrarMov([{
          peca_nome: `Financeiro · ${CAT_FIN_ROTULO[dados.categoria]}`, acao: 'financeiro',
          campo: mudou.length ? mudou.join(', ') : 'descrição/motivo',
          valor_anterior: mudou.map((k) => `${k}: ${lanc[k]}`).join(' · ') || '—',
          valor_novo: mudou.map((k) => `${k}: ${dados[k]}`).join(' · ') || dados.descricao || '—',
          motivo: dados.motivo,
        }]);
        toast('Lançamento atualizado.', 'ok');
      }
      fecharModal();
      await carregarFin();
      telaFinanceiro($('#conteudo'));
    } catch (err) { toast(msgErro(err), 'err'); }
  });
}

function excluirLancamento(t) {
  if (!t) return;
  abrirModal({
    titulo: 'Excluir lançamento',
    corpo: `
      <p style="margin:0">Excluir <b>${esc(t.descricao || CAT_FIN_ROTULO[t.categoria])}</b> de ${brl(t.valor)}? O registro fica guardado no histórico.</p>
      <div class="field"><label>Motivo da exclusão *</label><input class="input" id="fl-motivo" placeholder="Ex.: lançamento duplicado"></div>`,
    rodape: `<button class="btn btn-ghost" id="fl-cancelar">Cancelar</button><button class="btn btn-danger" id="fl-confirmar">Excluir</button>`,
  });
  $('#fl-cancelar').addEventListener('click', fecharModal);
  $('#fl-confirmar').addEventListener('click', async () => {
    const motivo = $('#fl-motivo').value.trim();
    if (!motivo) { toast('Informe o motivo.', 'err'); return; }
    try {
      const { error } = await sb.from('financeiro').update({ ativo: false, motivo, atualizado_em: new Date().toISOString() }).eq('id', t.id);
      if (error) throw error;
      await registrarMov([{
        peca_nome: `Financeiro · ${CAT_FIN_ROTULO[t.categoria]}`, acao: 'financeiro',
        campo: 'exclusão', valor_anterior: `${t.tipo === 'entrada' ? '+' : '−'} ${brl(t.valor)}`, valor_novo: 'excluído', motivo,
      }]);
      toast('Lançamento excluído.', 'ok');
      fecharModal();
      await carregarFin();
      telaFinanceiro($('#conteudo'));
    } catch (err) { toast(msgErro(err), 'err'); }
  });
}

async function abrirFormVenda() {
  if (!pecas.length) await carregarPecas();
  const disponiveis = pecas.filter((p) => p.quantidade > 0);
  abrirModal({
    titulo: 'Registrar venda',
    corpo: `
      <p class="hint" style="margin:0">Registra a entrada no financeiro e baixa a quantidade do estoque.</p>
      <form id="form-venda" class="form-grid">
        <div class="field span-2"><label>Peça vendida</label>
          <select class="select" id="v-peca">
            <option value="">Venda sem peça cadastrada</option>
            ${disponiveis.map((p) => `<option value="${p.id}">${esc(p.nome)}${p.codigo ? ' · ' + esc(p.codigo) : ''} (${p.quantidade} em estoque)</option>`).join('')}
          </select></div>
        <div class="field"><label>Quantidade</label><input class="input" id="v-qtd" type="number" min="1" step="1" value="1"></div>
        <div class="field"><label>Valor total da venda (R$) *</label><input class="input" id="v-valor" type="number" min="0" step="0.01" required></div>
        <div class="field"><label>Data</label><input class="input" id="v-data" type="date" value="${hojeISO()}"></div>
        <div class="field span-2"><label>Observação (opcional)</label><input class="input" id="v-obs" placeholder="Ex.: cliente João, pagou no Pix"></div>
      </form>`,
    rodape: `<button class="btn btn-ghost" id="v-cancelar">Cancelar</button><button class="btn btn-primary" type="submit" form="form-venda">Registrar venda</button>`,
  });

  const calc = () => {
    const p = pecas.find((x) => x.id === $('#v-peca').value);
    const q = parseInt($('#v-qtd').value || '1', 10) || 1;
    if (p) $('#v-valor').value = (Number(p.preco_venda || 0) * q).toFixed(2);
  };
  $('#v-peca').addEventListener('change', calc);
  $('#v-qtd').addEventListener('input', calc);
  $('#v-cancelar').addEventListener('click', fecharModal);

  $('#form-venda').addEventListener('submit', async (e) => {
    e.preventDefault();
    const peca = pecas.find((x) => x.id === $('#v-peca').value);
    const qtd = parseInt($('#v-qtd').value || '1', 10);
    const valor = n($('#v-valor').value);
    const data = $('#v-data').value || hojeISO();
    const obs = $('#v-obs').value.trim();
    if (valor <= 0) { toast('Informe o valor da venda.', 'err'); return; }
    if (peca && (qtd < 1 || qtd > peca.quantidade)) { toast('Quantidade maior que o estoque disponível.', 'err'); return; }
    try {
      const descricao = peca ? `Venda: ${qtd}x ${peca.nome}` : (obs || 'Venda');
      const { error: e1 } = await sb.from('financeiro').insert({
        tipo: 'entrada', categoria: 'venda', descricao, valor, data, ativo: true,
        peca_id: peca ? peca.id : null, motivo: obs || null, criado_por: sessao.user.id,
      });
      if (e1) throw e1;
      if (peca) {
        const novaQtd = peca.quantidade - qtd;
        const { error: e2 } = await sb.from('pecas').update({ quantidade: novaQtd, atualizado_em: new Date().toISOString() }).eq('id', peca.id);
        if (e2) throw e2;
        await registrarMov([{
          peca_id: peca.id, peca_nome: peca.nome, acao: 'venda',
          campo: 'quantidade', valor_anterior: String(peca.quantidade), valor_novo: String(novaQtd),
          motivo: `Venda de ${qtd} unidade(s) por ${brl(valor)}${obs ? ' — ' + obs : ''}`,
        }]);
      }
      toast('Venda registrada e estoque baixado.', 'ok');
      fecharModal();
      await carregarPecas(); await carregarFin();
      telaFinanceiro($('#conteudo'));
    } catch (err) { toast(msgErro(err), 'err'); }
  });
}

/* ------------------------------------------------------------------ */
/*  EXPORTAÇÃO (PNG / PDF)                                             */
/* ------------------------------------------------------------------ */
async function gerarCanvas(el) {
  if (!window.html2canvas) throw new Error('Biblioteca de imagem não carregou. Verifique a internet e tente de novo.');
  return window.html2canvas(el, {
    backgroundColor: getComputedStyle(document.body).backgroundColor,
    scale: 2, useCORS: true, logging: false,
  });
}

async function exportarPNG(el, nome) {
  try {
    toast('Gerando imagem...');
    const canvas = await gerarCanvas(el);
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `${nome}.png`;
    a.click();
    toast('Imagem baixada.', 'ok');
  } catch (e) { toast(msgErro(e), 'err'); }
}

async function exportarPDF(el, nome) {
  try {
    toast('Gerando PDF...');
    const canvas = await gerarCanvas(el);
    if (!window.jspdf) throw new Error('Biblioteca de PDF não carregou. Verifique a internet.');
    const { jsPDF } = window.jspdf;
    const img = canvas.toDataURL('image/png');
    const pdf = new jsPDF('p', 'mm', 'a4');
    const pw = pdf.internal.pageSize.getWidth();
    const ph = pdf.internal.pageSize.getHeight();
    const margem = 10;
    const larguraMax = pw - margem * 2;
    const alturaMax = ph - margem * 2;
    let w = larguraMax;
    let h = (canvas.height * w) / canvas.width;
    if (h > alturaMax) { h = alturaMax; w = (canvas.width * h) / canvas.height; }
    pdf.addImage(img, 'PNG', (pw - w) / 2, margem, w, h);
    pdf.save(`${nome}.pdf`);
    toast('PDF baixado.', 'ok');
  } catch (e) { toast(msgErro(e), 'err'); }
}

/* ------------------------------------------------------------------ */
/*  RELATÓRIOS                                                         */
/* ------------------------------------------------------------------ */
const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

function inicioSemanaISO(d) {
  const x = new Date(d);
  const dif = (x.getDay() + 6) % 7;
  x.setDate(x.getDate() - dif);
  return `${x.getFullYear()}-${pad2(x.getMonth() + 1)}-${pad2(x.getDate())}`;
}

function agregarPeriodos(modo) {
  const mapa = new Map();
  fin.forEach((t) => {
    const d = new Date(String(t.data).slice(0, 10) + 'T00:00:00');
    let chave, rotulo;
    if (modo === 'dia') { chave = String(t.data).slice(0, 10); rotulo = chave.slice(8, 10) + '/' + chave.slice(5, 7); }
    else if (modo === 'semana') { chave = inicioSemanaISO(d); rotulo = chave.slice(8, 10) + '/' + chave.slice(5, 7); }
    else if (modo === 'mes') { chave = String(t.data).slice(0, 7); rotulo = MESES[Number(chave.slice(5, 7)) - 1] + '/' + chave.slice(2, 4); }
    else { chave = String(t.data).slice(0, 4); rotulo = chave; }
    const cur = mapa.get(chave) || { chave, rotulo, entradas: 0, saidas: 0, qtd: 0 };
    if (t.tipo === 'entrada') cur.entradas += Number(t.valor || 0); else cur.saidas += Number(t.valor || 0);
    cur.qtd += 1;
    mapa.set(chave, cur);
  });
  let linhas = [...mapa.values()].sort((a, b) => a.chave.localeCompare(b.chave));
  const limite = modo === 'dia' ? 30 : modo === 'semana' ? 12 : modo === 'mes' ? 12 : 50;
  if (linhas.length > limite) linhas = linhas.slice(-limite);
  return linhas;
}

async function telaRelatorios(alvo) {
  if (!ehGestor()) { alvo.innerHTML = `<div class="card card-pad"><h3>Acesso restrito</h3></div>`; return; }
  await carregarFin();
  const linhas = agregarPeriodos(relModo);
  relDados = linhas;
  const totE = linhas.reduce((s, l) => s + l.entradas, 0);
  const totS = linhas.reduce((s, l) => s + l.saidas, 0);

  alvo.innerHTML = `
    ${cabecalho('Relatórios', 'Faturamento, despesas e resultado por período.',
      `<button class="btn" id="rel-png">Exportar PNG</button><button class="btn" id="rel-pdf">Exportar PDF</button>`)}

    <div class="card card-pad" style="margin-bottom:14px">
      <div class="seg" id="seg-rel">
        ${[['dia', 'Diário'], ['semana', 'Semanal'], ['mes', 'Mensal'], ['ano', 'Anual']].map(([v, r]) => `<button data-rel="${v}" class="${relModo === v ? 'active' : ''}">${r}</button>`).join('')}
      </div>
    </div>

    <div id="rel-export">
      <div style="display:flex; justify-content:space-between; align-items:baseline; padding:0 4px 8px">
        <b>Autopeças José Elden · Relatório ${({ dia: 'diário', semana: 'semanal', mes: 'mensal', ano: 'anual' })[relModo]}</b>
        <span class="hint">gerado em ${dataHora(new Date().toISOString())}</span>
      </div>
      <div class="grid grid-kpi" style="margin-bottom:14px">
        <div class="card kpi pos"><div class="k-label">Entradas</div><div class="k-value">${brl(totE)}</div><div class="k-hint">${linhas.length} período(s)</div></div>
        <div class="card kpi neg"><div class="k-label">Saídas</div><div class="k-value">${brl(totS)}</div><div class="k-hint">despesas, compras, salários</div></div>
        <div class="card kpi ${totE - totS >= 0 ? 'pos' : 'neg'}"><div class="k-label">Resultado</div><div class="k-value">${brl(totE - totS)}</div><div class="k-hint">entradas − saídas</div></div>
      </div>
      <div class="card chart-box" style="margin-bottom:14px">
        <div style="display:flex; gap:14px; font-size:12.5px; margin-bottom:6px">
          <span><span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:var(--ok);margin-right:5px"></span>Entradas</span>
          <span><span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:var(--danger);margin-right:5px"></span>Saídas</span>
        </div>
        <canvas id="grafico"></canvas>
      </div>
      <div class="card">
        <div class="table-wrap">
          <table class="table">
            <thead><tr><th>Período</th><th class="num">Entradas</th><th class="num">Saídas</th><th class="num">Resultado</th><th class="num">Lançamentos</th></tr></thead>
            <tbody>
              ${linhas.length ? linhas.slice().reverse().map((l) => `
                <tr><td class="cell-main">${esc(l.rotulo)}</td>
                  <td class="num">${brl(l.entradas)}</td>
                  <td class="num">${brl(l.saidas)}</td>
                  <td class="num" style="color:${l.entradas - l.saidas >= 0 ? 'var(--ok)' : 'var(--danger)'};font-weight:650">${brl(l.entradas - l.saidas)}</td>
                  <td class="num">${l.qtd}</td></tr>`).join('')
                : `<tr><td colspan="5"><div class="empty"><strong>Sem dados ainda</strong>Registre lançamentos no Financeiro para ver os relatórios.</div></td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    </div>`;

  $('#seg-rel').addEventListener('click', (e) => {
    const b = e.target.closest('[data-rel]');
    if (!b) return;
    relModo = b.dataset.rel;
    telaRelatorios(alvo);
  });
  $('#rel-png').addEventListener('click', () => exportarPNG($('#rel-export'), 'relatorio-jose-elden'));
  $('#rel-pdf').addEventListener('click', () => exportarPDF($('#rel-export'), 'relatorio-jose-elden'));

  desenharGrafico();
}

function desenharGrafico() {
  const cv = $('#grafico');
  if (!cv || !relDados) return;
  const css = getComputedStyle(document.documentElement);
  const corTexto = css.getPropertyValue('--muted').trim() || '#888';
  const corGrade = css.getPropertyValue('--border').trim() || '#ddd';
  const corEnt = css.getPropertyValue('--ok').trim() || '#13795b';
  const corSai = css.getPropertyValue('--danger').trim() || '#c92a2a';

  const W = cv.clientWidth || 600;
  const H = 260;
  const dpr = window.devicePixelRatio || 1;
  cv.width = Math.round(W * dpr);
  cv.height = Math.round(H * dpr);
  cv.style.height = H + 'px';
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);

  const dados = relDados;
  if (!dados.length) {
    ctx.fillStyle = corTexto; ctx.font = '13px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('Sem dados para mostrar', W / 2, H / 2);
    return;
  }

  const padL = 62, padR = 10, padT = 14, padB = 30;
  const pw = W - padL - padR, ph = H - padT - padB;
  const maxVal = Math.max(1, ...dados.map((d) => Math.max(d.entradas, d.saidas)));
  const escala = ph / maxVal;

  // grade + rótulos y
  ctx.strokeStyle = corGrade; ctx.fillStyle = corTexto; ctx.lineWidth = 1;
  ctx.font = '11px sans-serif'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  for (let i = 0; i <= 4; i++) {
    const v = (maxVal / 4) * i;
    const y = padT + ph - v * escala;
    ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(W - padR, y); ctx.stroke();
    ctx.fillText(compacto(v), padL - 6, y);
  }

  const passo = pw / dados.length;
  const barW = Math.max(3, Math.min(16, passo / 3));

  dados.forEach((d, i) => {
    const x = padL + i * passo + passo / 2;
    const hE = d.entradas * escala, hS = d.saidas * escala;
    ctx.fillStyle = corEnt;
    arredondarBarra(ctx, x - barW - 1, padT + ph - hE, barW, hE);
    ctx.fillStyle = corSai;
    arredondarBarra(ctx, x + 1, padT + ph - hS, barW, hS);

    // rótulo x (espaça conforme quantidade)
    const mostrar = dados.length <= 14 || i % Math.ceil(dados.length / 10) === 0;
    if (mostrar) {
      ctx.fillStyle = corTexto; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.font = '10.5px sans-serif';
      ctx.fillText(d.rotulo, x, padT + ph + 8);
    }
  });
}

function arredondarBarra(ctx, x, y, w, h) {
  if (h <= 0) return;
  const r = Math.min(4, w / 2, h);
  ctx.beginPath();
  ctx.moveTo(x, y + h);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h);
  ctx.closePath();
  ctx.fill();
}

function compacto(v) {
  if (v >= 1000000) return (v / 1000000).toFixed(1).replace('.', ',') + ' mi';
  if (v >= 1000) return (v / 1000).toFixed(1).replace('.', ',') + ' mil';
  return String(Math.round(v));
}

let resizeTimer = null;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if ($('#grafico') && relDados) desenharGrafico(); }, 150);
});

/* ------------------------------------------------------------------ */
/*  USUÁRIOS                                                           */
/* ------------------------------------------------------------------ */
async function telaUsuarios(alvo) {
  if (!ehGestor()) { alvo.innerHTML = `<div class="card card-pad"><h3>Acesso restrito</h3></div>`; return; }
  await carregarPerfis();
  const pendentes = perfis.filter((p) => p.papel === 'pendente');

  alvo.innerHTML = `
    ${cabecalho('Usuários', 'Aprove contas, defina o papel e controle o acesso.')}
    ${pendentes.length ? `<div class="card card-pad" style="margin-bottom:14px; border-color:var(--warn)">
      <b>${pendentes.length} conta(s) aguardando aprovação</b>
      <p class="hint" style="margin:6px 0 0">Escolha o papel na tabela abaixo para liberar o acesso.</p></div>` : ''}
    <div class="card">
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Nome</th><th>E-mail</th><th>Papel</th><th>Status</th><th>Criado em</th><th></th></tr></thead>
          <tbody>
            ${perfis.map((p) => `
              <tr>
                <td><div class="cell-main">${esc(p.nome || '—')}</div>${p.id === perfil.id ? '<div class="cell-sub">você</div>' : ''}</td>
                <td class="cell-sub">${esc(p.email || '')}</td>
                <td>
                  <select class="select" data-papel="${p.id}" ${p.id === perfil.id ? 'disabled' : ''} style="min-width:150px">
                    ${PAPEIS.map((r) => `<option value="${r}" ${p.papel === r ? 'selected' : ''}>${PAPEL_ROTULO[r]}</option>`).join('')}
                  </select>
                </td>
                <td>${p.papel === 'pendente'
                  ? `<span class="badge badge-warn">Aguardando</span>`
                  : p.ativo ? `<span class="badge badge-ok">Ativo</span>` : `<span class="badge badge-danger">Inativo</span>`}</td>
                <td class="cell-sub nowrap">${dataBR(p.criado_em)}</td>
                <td class="nowrap"><div class="row-actions">
                  <button class="btn btn-sm" data-senha="${p.id}">Redefinir senha</button>
                  ${p.id === perfil.id ? '' : `<button class="btn btn-sm ${p.ativo ? 'btn-danger' : ''}" data-ativo="${p.id}">${p.ativo ? 'Desativar' : 'Reativar'}</button>`}
                </div></td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>
    </div>
    <p class="hint" style="margin-top:12px">Como o funcionário entra: na tela de login ele clica em “Não tenho conta — cadastrar”, confirma o e-mail e depois você libera o papel aqui.</p>`;

  $$('[data-papel]').forEach((sel) => sel.addEventListener('change', async () => {
    const id = sel.dataset.papel;
    const papel = sel.value;
    try {
      const { error } = await sb.from('profiles').update({ papel, ativo: papel === 'pendente' ? false : true }).eq('id', id);
      if (error) throw error;
      toast('Papel atualizado.', 'ok');
      await carregarPerfis();
      telaUsuarios(alvo);
    } catch (err) { toast(msgErro(err), 'err'); }
  }));

  $$('[data-ativo]').forEach((b) => b.addEventListener('click', async () => {
    const p = perfis.find((x) => x.id === b.dataset.ativo);
    if (!p) return;
    try {
      const { error } = await sb.from('profiles').update({ ativo: !p.ativo }).eq('id', p.id);
      if (error) throw error;
      toast(p.ativo ? 'Usuário desativado.' : 'Usuário reativado.', 'ok');
      await carregarPerfis();
      telaUsuarios(alvo);
    } catch (err) { toast(msgErro(err), 'err'); }
  }));

  $$('[data-senha]').forEach((b) => b.addEventListener('click', async () => {
    const p = perfis.find((x) => x.id === b.dataset.senha);
    if (!p || !p.email) return;
    try {
      const { error } = await sb.auth.resetPasswordForEmail(p.email, { redirectTo: location.href.split('#')[0] });
      if (error) throw error;
      toast('Link de nova senha enviado para ' + p.email, 'ok');
    } catch (err) { toast(msgErro(err), 'err'); }
  }));
}

/* ------------------------------------------------------------------ */
/*  START                                                              */
/* ------------------------------------------------------------------ */
iniciar();
