import {test} from "node:test";
import assert from "node:assert/strict";
import {reportFields} from "@/lib/engines/report-chat";

test("chat extracts time, place and population without asking twice",()=>{
 assert.equal(reportFields("").next,"start");
 assert.equal(reportFields("Pothole").next,"location");
 const x=reportFields("Water outage\nLocation: Kinwat\nSince: 3 days\nImpact: 400 families","","C004");
 assert.equal(x.location,"Kinwat");
 assert.equal(x.impact?.count,400);
 assert.equal(x.next,"extra");
 assert.equal(reportFields("पाच दिवसांपासून ४०० कुटुंबांना पाणी नाही","किनवट").next,"extra");
 assert.equal(reportFields("तीन दिन से ५० घरों में पानी नहीं","किनवट").next,"extra");
});
test("requests use case context and suppress hazardous evidence prompts",()=>{
 assert.equal(reportFields("Pothole","","C001").evidence,"photo");
 assert.equal(reportFields("Blocked drain","","C008").evidence,"flow");
 assert.equal(reportFields("No water","","C004").evidence,"none");
 assert.equal(reportFields("Exposed wire near pothole","","C001").evidence,"none");
 assert.equal(reportFields("Please help","","C017").evidence,"none");
});

import {suggestCategory} from "@/components/paper/desk-notes";
test("category hints handle reordered pipe descriptions and prefer hazards",()=>{
 for(const s of ["Leaking pipe","Pipe leak","Burst water pipe","पाईप गळत आहे"])assert.equal(suggestCategory(s),"C003");
 assert.equal(suggestCategory("An exposed wire beside a leaking pipe"),"C010");
 assert.equal(suggestCategory("Water pipeline leaking and flooding the road"),"C003");
 assert.equal(suggestCategory("कचरा पाणीत पडला"),"C007");
});

test("spoken taluka and skipped questions stay consistent across turns",()=>{
 assert.equal(reportFields("किनवट येथे पाणी येत नाही").location,"किनवट");
 assert.equal(reportFields("Pipe leak","","C003",["location"]).next,"since");
 assert.equal(reportFields("Kinwat and Loha").location,undefined);
});
