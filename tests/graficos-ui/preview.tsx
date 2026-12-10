import { createRoot } from 'react-dom/client';
import { GraficosAcompanhamento } from '../../src/app/components/portfolio/GraficosAcompanhamento';
import { portfolioDemo } from '../../src/app/data/portfolioDemo';
import '../../src/styles.css';
createRoot(document.getElementById('root')!).render(<main style={{padding:20}}><p>Prévia isolada com dados fictícios</p><GraficosAcompanhamento projects={portfolioDemo} demonstrativo={false} organizacaoAtiva={null} onSelecionarOrganizacao={()=>{}}/></main>);
