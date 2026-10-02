export const MAX_BACKGROUND_BYTES=2*1024*1024;
export function appearanceTheme(value) {
  if(value!=='light'&&value!=='dark')throw new Error('THEME_INVALID');
  return value;
}
export function backgroundImageType(bytes) {
  if(bytes.length>MAX_BACKGROUND_BYTES||bytes.length<12)throw new Error('BACKGROUND_INVALID');
  if([137,80,78,71,13,10,26,10].every((value,i)=>bytes[i]===value))return 'image/png';
  if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'image/jpeg';
  if(String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP')return 'image/webp';
  throw new Error('BACKGROUND_INVALID');
}
export function ownsBackground(key,userId,metadata) {
  return Boolean(userId)&&key.startsWith(`backgrounds/${userId}/`)&&metadata?.ownerUserId===userId&&metadata?.kind==='background';
}
