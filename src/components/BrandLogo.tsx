import React from 'react';
export default function BrandLogo({compact=false}:{compact?:boolean}){
 return <svg className={`frexpress-logo ${compact?'compact':''}`} viewBox="0 0 239 40" role="img" aria-label="Frexpress²">
  <defs><path id="frex-f" d="M5 1.5H23L20.1 5H9.2L7.5 8.1H19.5L16.5 11.6H5.6L0.5 22.5H5.2L10 12.7H15.5L18.4 9.2H11.7L13.3 5.9H21.5L24 2.5H6.2Z" transform="scale(1.25 1.4)"/>
  <clipPath id="frex-clip"><use href="#frex-f"/></clipPath>
  <linearGradient id="frex-shine"><stop offset="0" stopColor="#fff" stopOpacity="0"/><stop offset=".5" stopColor="#fff"/><stop offset="1" stopColor="#fff" stopOpacity="0"/></linearGradient></defs>
  <g className="frex-mark"><use href="#frex-f" fill="currentColor"/><g clipPath="url(#frex-clip)"><rect className="frex-shine" x="-45" y="0" width="34" height="36" fill="url(#frex-shine)"/></g></g>
  <g className="frex-word" fill="currentColor">
   <g transform="translate(29 0)"><path d="M0 29L5 7H8V11L17 7H23L21 12H15L10 17L7 29Z"/></g>
   <g transform="translate(50 0)"><path fillRule="evenodd" d="M1 19L5 10L10 6H20L24 10L21 19H7L6 22H20L17 29H5L0 24Z M10 12H18L17 15H8Z"/></g>
   <g transform="translate(73 0)"><path d="M1 7H6L13 14L19 7H24L17 18L23 29H18L12 22L6 29H1L9 18Z"/></g>
   <g transform="translate(98 0)"><path fillRule="evenodd" d="M5 7H8L9 10L16 7H23L27 11L23 22L18 26H8L5 37H1Z M13 12H18L20 14L18 19H9L10 15Z"/></g>
   <g transform="translate(123 0)"><path d="M0 29L5 7H8V11L17 7H23L21 12H15L10 17L7 29Z"/></g>
   <g transform="translate(144 0)"><path fillRule="evenodd" d="M1 19L5 10L10 6H20L24 10L21 19H7L6 22H20L17 29H5L0 24Z M10 12H18L17 15H8Z"/></g>
   <g transform="translate(167 0)"><path d="M23 7H7L2 11L1 16L5 19H17L15 22H3L1 29H18L24 23L25 18L20 15H8L10 12H22Z"/></g>
   <g transform="translate(190 0)"><path d="M23 7H7L2 11L1 16L5 19H17L15 22H3L1 29H18L24 23L25 18L20 15H8L10 12H22Z"/></g>
   <g transform="translate(214 0) scale(.9)"><path d="M1 5L6 1H17L22 5L20 10L7 17H20L18 21H0L3 14L15 8L16 5H8L5 8Z"/></g>
  </g><text x="234" y="5" fontSize="8" fill="currentColor">²</text>
 </svg>
}