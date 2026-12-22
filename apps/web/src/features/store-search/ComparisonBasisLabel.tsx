'use client';

import { useLocale } from '../../providers/LocaleProvider';
import { basisLabel } from './labels';

export interface ComparisonBasisLabelProps {
  readonly basis: string;
  readonly className?: string | undefined;
}

export function ComparisonBasisLabel({ basis, className }: ComparisonBasisLabelProps) {
  const { dict } = useLocale();
  return (
    <span className={className ?? 'comparison-basis'}>
      {basisLabel(dict, basis)}
    </span>
  );
}
