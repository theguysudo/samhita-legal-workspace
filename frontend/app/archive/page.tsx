'use client';

// Exact template: public/templates/vasari.html (Leon Vasari — curved VHS archive shelf).
export default function ArchivePage() {
  return (
    <iframe
      src="/templates/vasari.html"
      title="Samhita Archive — Leon Vasari shelf"
      style={{ position: 'fixed', inset: 0, width: '100vw', height: '100vh', border: 0, display: 'block' }}
    />
  );
}
