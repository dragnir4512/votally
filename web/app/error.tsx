'use client';
import { useEffect } from 'react';
import { reportClientError } from '../lib/report-error';

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { reportClientError(error); }, [error]);
  return (
    <main className="empty"><h1>Oups · Oops</h1>
      <p className="muted">Une erreur est survenue. Réessaie dans un instant. · Something went wrong. Please try again shortly.</p>
      <button className="btn btn-primary" type="button" onClick={reset}>Réessayer · Retry</button></main>
  );
}
