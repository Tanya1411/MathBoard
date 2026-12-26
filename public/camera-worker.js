// Finds the person in small copies of the camera's picture, away from the board so that drawing stays smooth.
// It also keeps the time: a page in a background tab would otherwise slow its own timers and freeze the picture.
'use strict';
const HOME=self.location.href.replace(/[^/]*$/,''),SIZE=256;
let segmenter=null,last=null,clock=0;
async function load(){
 self.exports={};
 importScripts(HOME+'vendor/segmenter-0.10.14/vision.js');
 const {ImageSegmenter}=self.exports;
 segmenter=await ImageSegmenter.createFromOptions({wasmLoaderPath:HOME+'vendor/segmenter-0.10.14/engine.js',wasmBinaryPath:HOME+'vendor/segmenter-0.10.14/engine.wasm'},{
  baseOptions:{modelAssetPath:HOME+'assets/camera/selfie-segmenter.tflite',delegate:'CPU'},
  runningMode:'VIDEO',outputConfidenceMasks:true,outputCategoryMask:false,canvas:new OffscreenCanvas(SIZE,SIZE)
 });
}
function find(picture){
 const mask=new Uint8ClampedArray(SIZE*SIZE*4);
 clock=Math.max(clock+1,Math.round(performance.now()));
 segmenter.segmentForVideo(picture,clock,result=>{
  const seen=result.confidenceMasks[0].getAsFloat32Array();
  if(!last||last.length!==seen.length)last=Float32Array.from(seen);
  for(let i=0;i<seen.length;i++){
   // A little of the previous picture calms the trembling edge.
   const v=last[i]=seen[i]*.75+last[i]*.25,t=Math.min(1,Math.max(0,(v-.3)/.45));
   mask[i*4+3]=255*t*t*(3-2*t);
  }
 });
 return mask;
}
self.onmessage=async e=>{
 const {picture,clock}=e.data;
 // Coming closer without a background needs only the time, not the engine.
 if(clock){setInterval(()=>self.postMessage({tick:true}),40);self.postMessage({ready:true});return}
 try{
  if(!segmenter){await load();self.postMessage({ready:true});setInterval(()=>self.postMessage({tick:true}),40);return}
  const mask=find(picture);self.postMessage({mask:mask.buffer},[mask.buffer]);
 }catch(error){self.postMessage({error:String(error?.message||error)})}
 finally{picture?.close()}
};
