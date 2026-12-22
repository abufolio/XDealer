import type { CSSProperties, HTMLAttributes } from 'react';
import { cn } from './cn';

export interface SkeletonProps extends HTMLAttributes<HTMLDivElement> {
  readonly width?: string | number | undefined;
  readonly height?: string | number | undefined;
}

export function Skeleton({
  width,
  height,
  className,
  style,
  ...rest
}: SkeletonProps) {
  const mergedStyle: CSSProperties = {
    ...(width !== undefined ? { width } : {}),
    ...(height !== undefined ? { height } : {}),
    ...style,
  };
  return (
    <div
      {...rest}
      aria-hidden="true"
      className={cn('ui-skeleton', className)}
      style={mergedStyle}
    />
  );
}
