import assert from "node:assert/strict";
import test from "node:test";
import {splitIssues} from "@/components/paper/issues";
test("separate drafts isolate affected counts and protected issues",()=>{
 const parts=splitIssues("No water affecting 400 families in Kinwat and potholes near school and harassment at work");
 assert.deepEqual(parts.map(p=>p.category),["C004","C001","C017"]);
 assert.ok(!parts[1]?.body.includes("400"));
 assert.deepEqual(splitIssues("पाणी नाही आणि खड्डे आहेत").map(x=>x.category),["C004","C001"]);
 assert.deepEqual(splitIssues("पानी नहीं और गड्ढे हैं").map(x=>x.category),["C004","C001"]);
});
test("one incident with multiple effects stays together",()=>{
 assert.deepEqual(splitIssues("A pipe leak and flooding because of it"),[]);
 assert.deepEqual(splitIssues("There is a water pipeline leaking near the bus stand. Clean water is flooding the road and houses get very low pressure."),[]);
 assert.deepEqual(splitIssues("Potholes and road damage"),[]);
});
