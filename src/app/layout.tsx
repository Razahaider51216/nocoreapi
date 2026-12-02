import type { Metadata } from 'next';
import '@fontsource-variable/inter';
import '@fontsource-variable/noto-sans-thai';
import './globals.css';
export const metadata:Metadata={title:{default:'NCore API — Smart Payment. Seamless Integration.',template:'%s | NCore API'},description:'Self-hosted payment infrastructure for developers. Sandbox available. Production requires a verified authorized bank event provider.'};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="th" suppressHydrationWarning><body>{children}</body></html>;}
