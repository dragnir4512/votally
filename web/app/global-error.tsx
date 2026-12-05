'use client';
import { useEffect } from 'react';
import { reportClientError } from '../lib/report-error';

// Dernier filet : une erreur dans la mise en page racine elle-même. Le reste passe par app/error.tsx.
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { reportClientError(error); }, [error]);
  return (
    <html lang="fr"><body>
      <main className="empty"><h1>Oups · Oops</h1>
        <p>Une erreur est survenue. Réessaie dans un instant. · Something went wrong. Please try again shortly.</p>
        <button type="button" onClick={reset}>Réessayer · Retry</button></main>
    </body></html>
  );
}
