'use client';

import React from 'react';

export default function FooterLink() {
  return (
    <a
      href="https://www.youtube.com/@tubeguruji"
      target="_blank"
      rel="noopener noreferrer"
      style={{ color: '#71717a', textDecoration: 'underline', transition: 'color 0.2s' }}
      onMouseEnter={(e) => (e.currentTarget.style.color = '#38bdf8')}
      onMouseLeave={(e) => (e.currentTarget.style.color = '#71717a')}
    >
      Tubeguruji
    </a>
  );
}
