import React from 'react';
export default function PageHeading({eyebrow,title,description,right}:{eyebrow:string;title:string;description?:string;right?:React.ReactNode}){
 return <div className="page-heading"><div><p className="eyebrow">{eyebrow}</p><h1>{title}</h1>{description&&<p className="muted">{description}</p>}</div>{right}</div>;
}