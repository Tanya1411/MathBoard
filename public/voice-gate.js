// Silences the microphone between phrases of a recorded lesson. Runs after the noise filter, in the audio thread.
// It follows the level of the background by itself, so a steady hiss of any loudness stays closed.
const BLOCK=480,LOOKAHEAD=2400,db=x=>10**(x/20);
const QUIETEST=db(-54),ABOVE=db(9),CLOSED=db(-50);
class VoiceGate extends AudioWorkletProcessor{
 constructor(){
  super();
  this.delay=new Float32Array(LOOKAHEAD);this.at=0;
  this.sum=0;this.n=0;this.loud=0;this.hold=0;this.gain=CLOSED;
  // The quietest blocks of the last seconds: the background, also while somebody speaks.
  this.lows=new Float32Array(8);this.low=0;this.lowest=Infinity;this.blocks=0;this.filled=0;
 }
 measure(level){
  this.lowest=Math.min(this.lowest,level);
  if(++this.blocks===40){this.lows[this.low]=this.lowest;this.low=(this.low+1)%8;this.filled=Math.min(8,this.filled+1);this.lowest=Infinity;this.blocks=0;}
  let floor=this.lowest;for(let i=0;i<this.filled;i++)floor=Math.min(floor,this.lows[i]);
  // A mouse click is shorter than a syllable, so one loud block does not open the gate.
  this.loud=level>Math.max(QUIETEST,floor*ABOVE)?this.loud+1:0;
  if(this.loud>=4)this.hold=35;else if(this.hold)this.hold--;
 }
 process(inputs,outputs){
  const input=inputs[0][0],output=outputs[0][0];
  for(let i=0;i<output.length;i++){
   const x=input?input[i]:0;
   this.sum+=x*x;
   if(++this.n===BLOCK){this.measure(Math.sqrt(this.sum/BLOCK));this.sum=0;this.n=0;}
   const target=this.hold?1:CLOSED;
   this.gain+=(target-this.gain)*(target>this.gain?0.004:0.0004);
   output[i]=this.delay[this.at]*this.gain;
   this.delay[this.at]=x;this.at=(this.at+1)%LOOKAHEAD;
  }
  return true;
 }
}
registerProcessor('mathboard-voice-gate',VoiceGate);
