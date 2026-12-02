// Web document root for ShamFit: enforces responsive mobile viewport sizing,
// prevents iOS Safari/Chrome tap-zoom and input auto-zoom, fills dynamic browser
// height (`100dvh`), and blocks accidental horizontal overflow on any device.

import { ScrollViewStyleReset } from 'expo-router/html';
import type { PropsWithChildren } from 'react';

const RESPONSIVE_CSS = `
html, body, #root {
  width: 100%;
  max-width: 100%;
  height: 100%;
  height: 100dvh;
  overflow: hidden;
  background-color: #050607;
  touch-action: manipulation;
  -webkit-text-size-adjust: 100%;
  overscroll-behavior: none;
}
*, *::before, *::after {
  box-sizing: border-box;
  touch-action: manipulation;
}
@media (pointer: coarse) {
  input, textarea, select {
    font-size: 16px !important;
  }
}
`;

export default function Root({ children }: PropsWithChildren) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover"
        />
        <ScrollViewStyleReset />
        <style id="shamfit-responsive" dangerouslySetInnerHTML={{ __html: RESPONSIVE_CSS }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
