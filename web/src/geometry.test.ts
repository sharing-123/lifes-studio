import {describe,it,expect} from 'vitest';
import {polygonArea,pathLength,measurements} from './geometry';
describe('geometry and physical calibration',()=>{
 it('measures an analytical rectangle on a non-square image',()=>{const p=[{x:0,y:0},{x:.5,y:0},{x:.5,y:.5},{x:0,y:.5}];expect(polygonArea(p,640,480)).toBe(76800);expect(pathLength(p,640,480,true)).toBe(1120);});
 it('never emits mm without a scale on the same frame',()=>{const a={kind:'caliper' as const,points:[{x:0,y:0},{x:.5,y:0}],frame:5};expect(measurements([a],640,480,5)[0].length_mm).toBeNull();expect(measurements([a,{kind:'scale',points:a.points,frame:4,mm:10}],640,480,5)[0].length_mm).toBeNull();expect(measurements([a,{kind:'scale',points:a.points,frame:5,mm:10}],640,480,5)[0].length_mm).toBe(10);});
});
