import { useState } from 'react';
import { Package } from 'lucide-react';

interface ProductImageProps {
  src?: string | null;
  alt: string;
  sizeClass?: string;
}

export function ProductImage({ src, alt, sizeClass = 'w-10 h-10' }: ProductImageProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`${sizeClass} rounded-lg bg-emerald-50/70 border border-emerald-950/10 flex items-center justify-center shrink-0 text-emerald-700`}
        aria-label={alt}
      >
        <Package className="w-1/2 h-1/2 stroke-[1.75]" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${sizeClass} rounded-lg object-cover border border-slate-200 bg-white shrink-0`}
    />
  );
}
