import { createFileRoute } from '@tanstack/react-router';

// A lista histórica de credenciais não deve ser reutilizada. A criação de
// contas é feita pela administração depois da implantação.
export const Route = createFileRoute('/api/admin/seed-usuarios')({
  server: {
    handlers: {
      GET: async () => Response.json(
        { ok: false, error: 'Semeadura histórica de usuários desativada. Cadastre as contas pela administração.' },
        { status: 410, headers: { 'Cache-Control': 'no-store' } },
      ),
    },
  },
});
