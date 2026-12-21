import React from 'react';
import BrandLogo from '../components/BrandLogo';
export default function LoadingScreen({label='Preparing your space'}:{label?:string}){
 return <main className="boot" aria-live="polite"><div className="boot-logo"><BrandLogo/></div><span>{label}</span></main>;
}