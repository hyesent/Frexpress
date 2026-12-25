import {supabase} from './supabase';

const AVATAR_SIZE=200;
const WEBP_QUALITIES=[0.85,0.82,0.80];

async function loadImage(file:File):Promise<ImageBitmap|HTMLImageElement>{
 if(typeof createImageBitmap==='function'){
  try{return await createImageBitmap(file,{imageOrientation:'from-image'})}catch{/* Fall back to the browser's image element decoder. */}
 }
 return new Promise((resolve,reject)=>{const url=URL.createObjectURL(file);const image=new Image();image.onload=()=>{URL.revokeObjectURL(url);resolve(image)};image.onerror=()=>{URL.revokeObjectURL(url);reject(new Error('This image format is not supported by your browser. Try a JPG, PNG, WebP, GIF, AVIF or SVG image.'))};image.src=url});
}

export async function createProfileAvatarWebp(file:File):Promise<Blob>{
 if(!file.type.startsWith('image/'))throw new Error('Choose an image file.');
 const image=await loadImage(file);
 if(image instanceof HTMLImageElement?(!image.naturalWidth||!image.naturalHeight):(!image.width||!image.height))throw new Error('The selected image is empty.');
 const sourceWidth=image instanceof HTMLImageElement?image.naturalWidth:image.width;
 const sourceHeight=image instanceof HTMLImageElement?image.naturalHeight:image.height;
 const canvas=document.createElement('canvas');canvas.width=AVATAR_SIZE;canvas.height=AVATAR_SIZE;
 const ctx=canvas.getContext('2d');if(!ctx)throw new Error('Image processing is unavailable in this browser.');
 const side=Math.min(sourceWidth,sourceHeight);
 const sx=(sourceWidth-side)/2,sy=(sourceHeight-side)/2;
 ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(image,sx,sy,side,side,0,0,AVATAR_SIZE,AVATAR_SIZE);
 if(typeof ImageBitmap!=='undefined'&&image instanceof ImageBitmap)image.close();
 let blob:Blob|null=null;
 for(const quality of WEBP_QUALITIES){
  const converted=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error('Could not convert the image to WebP.')),'image/webp',quality));
  blob=converted;
  if(converted.size<=25*1024)break;
 }
 if(!blob||blob.type!=='image/webp')throw new Error('This browser cannot encode WebP images.');
 if(blob.size>25*1024)throw new Error('This image is still larger than 25 KB after resizing. Try a less detailed or less noisy picture.');
 return blob;
}

export async function uploadProfileAvatar(file:File,userId:string):Promise<string>{
 if(!supabase)throw new Error('Supabase Storage is not configured.');
 if(!userId)throw new Error('Your account session is missing. Sign in again.');
 const blob=await createProfileAvatarWebp(file);
 const path=`${userId}.webp`;
 const {error}=await supabase.storage.from('avatars').upload(path,blob,{contentType:'image/webp',cacheControl:'3600',upsert:true});
 if(error)throw new Error(error.message);
 const {data}=supabase.storage.from('avatars').getPublicUrl(path);
 return `${data.publicUrl}?v=${Date.now()}`;
}


/** Remove the account-owned avatar object. The bucket policy restricts this path to its owner. */
export async function removeProfileAvatar(userId:string):Promise<void>{
 if(!supabase)throw new Error('Supabase Storage is not configured.');
 if(!userId)throw new Error('Your account session is missing. Sign in again.');
 const {error}=await supabase.storage.from('avatars').remove([`${userId}.webp`]);
 if(error)throw new Error(error.message);
}
