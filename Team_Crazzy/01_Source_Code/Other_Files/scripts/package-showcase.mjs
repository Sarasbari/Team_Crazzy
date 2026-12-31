// Creates a self-contained, local-only presentation of the same role switcher used on the homepage.
import {build} from "esbuild";
import {readFile,writeFile} from "node:fs/promises";
const {outputFiles}=await build({
  stdin:{contents:'import {createRoot} from "react-dom/client";import {Edition} from "./Frontend/components/showcase/edition";createRoot(document.getElementById("app")).render(<Edition offline/>);',
    loader:"tsx",resolveDir:process.cwd()},
  bundle:true,platform:"browser",jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'},
  write:false,minify:true,legalComments:"inline",
});
const art=await readFile("Frontend/public/paper/jan-sabha.webp");
const field=await readFile("Frontend/public/paper/field-notes.webp");
const css=(await readFile("Frontend/components/showcase/edition.css","utf8")).replace("/paper/field-notes.webp","data:image/webp;base64,"+field.toString("base64")).replace("/paper/jan-sabha.webp","data:image/webp;base64,"+art.toString("base64"));
const html=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>NivaranOS · Jan Sabha</title><style>body{margin:0}button,input,textarea,select{font:inherit}button{cursor:pointer}a{color:inherit}${css}</style></head>
<body><div id="app"></div><script>${outputFiles[0].text.replaceAll("</script","<\\/script")}</script></body></html>`;
await writeFile(process.argv[2]||"NivaranOS.html",html);
