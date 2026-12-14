import type { ReactNode } from 'react';

export default function PageHeader({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <div className="mb-8">
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
        {title}
      </h1>
      <p className="mt-1.5 max-w-2xl text-[14px] leading-relaxed text-slate-500">
        {description}
      </p>
      {children}
    </div>
  );
}
