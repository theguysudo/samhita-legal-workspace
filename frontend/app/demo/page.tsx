import React from 'react';
import App1Demo from '@/components/ui/app-1-demo';

export default function App1DemoPage() {
  return (
    <React.Suspense fallback={null}>
      <App1Demo />
    </React.Suspense>
  );
}
