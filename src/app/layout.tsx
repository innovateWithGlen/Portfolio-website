import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import portfolioData from '@/data/portfolio.json';
import type { PortfolioData } from '@/data/types';
import './globals.css';

const { ui } = portfolioData as PortfolioData;
const title = 'Glen Monteiro — Web & Mobile App Developer';
const description = 'Glen Monteiro builds web and mobile apps, custom CRM systems, e-commerce websites, and digital visibility strategies for businesses.';
const socialPortrait = ui.portrait?.src ?? '/images/og-image.jpg';
// Applied before first paint so returning light-theme visitors never see a
// dark flash while React hydrates.
const themeScript = `try{if(localStorage.getItem('glenweb-theme')==='light'){document.documentElement.classList.add('theme-light');document.documentElement.style.colorScheme='light';}}catch(e){}`;

export const metadata: Metadata = {
  metadataBase: new URL('https://glenmonteiro.dev'),
  title: { default: title, template: '%s | Glen Monteiro' },
  description,
  alternates: { canonical: '/' },
  keywords: [
    'Glen Monteiro',
    'full stack developer',
    'web and mobile app developer',
    'MERN developer Bengaluru',
    'custom CRM development',
    'management systems',
    'e-commerce website developer',
    'SEO GEO AEO specialist',
    'NFC QR Google reviews cards',
  ],
  authors: [{ name: ui.name, url: ui.linkedin }],
  creator: ui.name,
  openGraph: {
    type: 'website',
    url: 'https://glenmonteiro.dev',
    title,
    description,
    siteName: ui.name,
    images: [{ url: socialPortrait, alt: `${ui.name} portrait` }],
  },
  twitter: { card: 'summary_large_image', title, description, images: [socialPortrait] },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  themeColor: '#030304',
  colorScheme: 'dark',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  const personSchema = {
    '@context': 'https://schema.org',
    '@type': 'ProfessionalService',
    name: `${ui.name} — Web & Mobile App Developer`,
    url: 'https://glenmonteiro.dev',
    image: socialPortrait,
    description,
    email: ui.email,
    sameAs: [ui.linkedin, ui.bookingUrl],
    founder: {
      '@type': 'Person',
      name: ui.name,
      jobTitle: ui.role,
      alumniOf: ui.education.institution,
      sameAs: [ui.linkedin],
    },
    areaServed: 'Worldwide',
    priceRange: '$$',
  };

  // Escape markup-significant characters so content saved through the dev
  // admin can never break out of the JSON-LD script tag.
  const jsonLd = JSON.stringify(personSchema)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');

  return (
    <html lang="en">
      <body>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: jsonLd }}
        />
        {children}
      </body>
    </html>
  );
}
