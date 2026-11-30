import type { ReactNode } from 'react';

/** Cores compartilhadas para os estados efetivamente registrados. */
export function IndicadorStatus({ valor, children, plano = false }: { valor: string; children?: ReactNode; plano?: boolean }) {
  const cor = plano && valor === 'Concluído' ? 'bg-[#dbeafe] text-[#1d4ed8]'
    : plano && valor === 'Em andamento' ? 'bg-[#fef3c7] text-[#a16207]'
    : valor === 'Concluído' || valor === 'Aprovada' || valor === 'Executado'
    ? 'bg-[#dcfce7] text-[#15803d]'
    : valor === 'Em andamento' || valor === 'Parcial'
      ? 'bg-[#dbeafe] text-[#1d4ed8]'
      : valor === 'A iniciar'
        ? 'bg-[#ede9fe] text-[#6d28d9]'
        : valor === 'Atrasada' || valor === 'Recusada'
          ? 'bg-[#fee2e2] text-[#b91c1c]'
          : 'bg-[#fef3c7] text-[#a16207]';
  return <span className={`inline-block max-w-full rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-tight break-normal ${cor}`}>{children ?? valor}</span>;
}
