// Fixed QR version 5-L, byte mode, mask 0. Capacity: 106 UTF-8 bytes.
export function qrMatrix(value:string): boolean[][] | null {
 const bytes=Array.from(new TextEncoder().encode(value)); if(bytes.length>106)return null;
 const bits:number[]=[];const push=(n:number,len:number)=>{for(let i=len-1;i>=0;i--)bits.push((n>>>i)&1)};
 push(4,4);push(bytes.length,8);bytes.forEach(b=>push(b,8));push(0,Math.min(4,864-bits.length));while(bits.length%8)bits.push(0);
 const d:number[]=[];for(let i=0;i<bits.length;i+=8)d.push(parseInt(bits.slice(i,i+8).join(""),2));while(d.length<108)d.push(d.length%2===Math.ceil(bits.length/8)%2?236:17);
 const mul=(a:number,b:number)=>{let z=0;while(b){if(b&1)z^=a;a<<=1;if(a&256)a^=285;b>>=1;}return z};
 let gen=[1];let root=1;for(let i=0;i<26;i++){const g=Array(gen.length+1).fill(0);gen.forEach((a,j)=>{g[j]^=a;g[j+1]^=mul(a,root)});gen=g;root=mul(root,2)}
 const ecc=Array(26).fill(0);d.forEach(a=>{const f=a^ecc.shift()!;ecc.push(0);for(let j=0;j<26;j++)ecc[j]^=mul(gen[j+1],f)});
 const all=[...d,...ecc];const n=37;const m=Array.from({length:n},()=>Array(n).fill(false));const f=Array.from({length:n},()=>Array(n).fill(false));
 const set=(x:number,y:number,v:boolean)=>{if(x>=0&&x<n&&y>=0&&y<n){m[y][x]=v;f[y][x]=true}};
 function finder(x:number,y:number){for(let dy=-4;dy<=4;dy++)for(let dx=-4;dx<=4;dx++){const s=Math.max(Math.abs(dx),Math.abs(dy));set(x+dx,y+dy,s!==2&&s!==4)}}
 finder(3,3);finder(n-4,3);finder(3,n-4);
 for(let i=8;i<n-8;i++){set(i,6,i%2===0);set(6,i,i%2===0)}
 for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++)set(30+dx,30+dy,Math.max(Math.abs(dx),Math.abs(dy))!==1);
 // Format information: L (01), mask 0, BCH + XOR 0x5412 = 0x77c4.
 const fmt=0x77c4;const b=(i:number)=>!!((fmt>>i)&1);
 for(let i=0;i<6;i++)set(8,i,b(i));set(8,7,b(6));set(8,8,b(7));set(7,8,b(8));for(let i=9;i<15;i++)set(14-i,8,b(i));
 for(let i=0;i<8;i++)set(n-1-i,8,b(i));for(let i=8;i<15;i++)set(8,n-15+i,b(i));set(8,n-8,true);
 let k=0;for(let x=n-1;x>0;x-=2){if(x===6)x--;const up=((x+1)&2)===0;for(let i=0;i<n;i++){const y=up?n-1-i:i;for(let j=0;j<2;j++){const col=x-j;if(f[y][col])continue;const bit=k<all.length*8?((all[k>>>3]>>>(7-(k&7)))&1):0;k++;m[y][col]=!!(bit^(((col+y)%2===0)?1:0))}}}
 return m;
}
