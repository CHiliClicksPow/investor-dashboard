export const metadata = {
  title: 'Pitch Our Way — Investor Matching',
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/pow-mark.png', sizes: '256x256', type: 'image/png' },
    ],
    shortcut: '/favicon.ico',
    apple: '/pow-mark.png',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          href="https://fonts.googleapis.com/css2?family=Sora:wght@500;600;700&family=DM+Sans:wght@400;500;600&family=Inter:wght@400;500;600;700;800&display=swap"
          rel="stylesheet"
        />
      </head>
      <body style={{ margin: 0, fontFamily: "Inter, 'Inter Fallback', system-ui, sans-serif", color: '#0b1b33' }}>{children}</body>
    </html>
  );
}
