import type { Metadata } from 'next';
import AuthShell from '../../components/auth/AuthShell';

export const metadata: Metadata = { title: 'Connexion — VOTALLY', robots: { index: false, follow: false } };
export default function Layout({ children }: { children: React.ReactNode }) { return <AuthShell variant="login">{children}</AuthShell>; }
