// Synthetic audio only. Run with credentials explicitly provided to this process.
import {POST} from "../../Frontend/app/api/v1/intake/voice/route";
import {flushLangfuse} from "../../Backend/lib/telemetry/langfuse";
import {runGeminiCall1} from "../../Backend/lib/ai/gemini";
import {categories} from "../tests/integration/cleanup-fixture";

const samples=[
  ["mr-IN","किनवटमध्ये पाच दिवसांपासून पाणी येत नाही. चारशे कुटुंबांना त्रास होतोय."],
  ["hi-IN","किनवट में पाँच दिन से पानी नहीं आ रहा है। चार सौ परिवार परेशान हैं।"],
  ["en-IN","In Kinwat we have had no water supply for five days. Four hundred families are affected."]
] as const;

async function main(){
  if(process.env.PAPER_PROVIDERS!=="1"||!process.env.SARVAM_API_KEY)throw Error("Provider opt-in required");
  for(const [language_code,text] of samples){
    const r=await fetch("https://api.sarvam.ai/text-to-speech",{
      method:"POST",redirect:"error",signal:AbortSignal.timeout(30000),
      headers:{"api-subscription-key":process.env.SARVAM_API_KEY,"content-type":"application/json"},
      body:JSON.stringify({text,language_code,model:"bulbul:v3",speaker:"shubh"})
    });
    const data=await r.json();
    if(!r.ok)throw Error("Synthetic audio "+r.status+" "+String(data.error?.code??""));
    const body=new FormData();
    body.set("file",new Blob([new Uint8Array(Buffer.from(data.audios[0],"base64"))],{type:"audio/wav"}),"synthetic.wav");
    body.set("language_code",language_code);
    const res=await POST(new Request("http://127.0.0.1/api/v1/intake/voice",{method:"POST",body}));
    const audio=await res.json();
    if(!audio.transcript){console.log(language_code,res.status,audio.code);process.exitCode=1;continue}
    const {output}=await runGeminiCall1({normalizedText:audio.transcript,categories,talukaHint:null,localityHint:null});
    console.log(language_code,audio.transcript,output.category_id,output.language,output.taluka_extracted);
    if(output.category_id!=="C004"||output.language!==language_code)process.exitCode=1;
  }
  await flushLangfuse();
}
main().catch(e=>{console.error(e.message?.startsWith("Synthetic audio")?e.message:"Voice verification failed");process.exitCode=1});
