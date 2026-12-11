/* Modelos da montagem Mini Portal (mesa, máquina, calços, garras laterais, garras de cima, garras por dentro).
 * Compartilhado pela vista 3D do Processo e pelo Simulador CNC: mesmas peças, mesmas posições (process.json).
 * Coordenadas da cena do Processo: X do programa, Z = −Y, mesa em y≈117, topo dos calços em 212.
 * Dimensões ilustrativas; posições das garras por dentro derivadas dos percursos (scripts/check_inner_clamps.py).
 */
const MiniPortalSetup=(()=>{
function build(scene,PROCESS_CONFIG,opt={}){
 const shadows=opt.shadows!==false;
 const mat=(color,metalness=.25,roughness=.65)=>new THREE.MeshStandardMaterial({color,metalness,roughness});
 const box=(parent,w,h,d,x,y,z,material)=>{const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),material);m.position.set(x,y,z);m.castShadow=shadows;m.receiveShadow=shadows;parent.add(m);return m};
 let supports,clamps,strapClamps,innerClamps,machine;
 const metal=mat(0x8094a3,.55,.5),steel=mat(0x526878,.65,.4),blue=mat(0x376fa5,.35,.5),dark=mat(0x455661,.55,.5),caseMat=mat(0xe5e9e8,.05,.7),supportMat=mat(0xa2b3ba,.65,.5);
 const table=new THREE.Group();scene.add(table);box(table,1840,85,1060,0,75,0,metal);box(table,1660,130,920,0,-32,0,dark);
 for(let z=-430;z<=430;z+=108)box(table,1840,2,10,0,119,z,steel);
 machine=new THREE.Group();scene.add(machine);box(machine,1980,90,1120,0,-130,-170,caseMat);box(machine,180,1130,230,-890,465,-580,caseMat);box(machine,180,1130,230,890,465,-580,caseMat);box(machine,1790,210,230,0,915,-580,caseMat);box(machine,520,670,110,0,500,-665,caseMat);box(machine,75,560,8,-155,510,-600,metal);box(machine,75,560,8,155,510,-600,metal);box(machine,500,70,250,0,715,-490,caseMat).name='machine-carriage';box(machine,180,270,150,0,520,-480,metal).name='machine-head';
 // Fixture coordinates are process illustrations, never extracted from the TAP.
 const fixtureSites=PROCESS_CONFIG.fixture.schematic_coordinates_mm.map(site=>({side:Math.sign(site.anchor_x),z:site.z,anchorX:site.anchor_x,contactX:site.contact_x}));
 supports=new THREE.Group();supports.name="four-end-supports";scene.add(supports);
 fixtureSites.forEach((site,i)=>{
  const g=new THREE.Group();g.name="support-"+i;g.position.set(site.contactX,120,site.z);
  g.userData={role:"load-support",site:i,top:212,footprint:{width:50,depth:60},provenance:"dados de processo / validação humana"};supports.add(g);
  box(g,50,88,60,0,44,0,supportMat);
  box(g,50,4,60,0,90,0,metal);
  const edge=new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(50,92,60)),new THREE.LineBasicMaterial({color:0x526571}));
  edge.position.y=46;g.add(edge);
 });
 clamps=new THREE.Group();clamps.name="lateral-end-clamps";scene.add(clamps);
 function socketBolt(parent,x,y,z){const bolt=new THREE.Mesh(new THREE.CylinderGeometry(11,11,12,24),metal);bolt.position.set(x,y,z);parent.add(bolt);const socket=new THREE.Mesh(new THREE.CylinderGeometry(5.5,5.5,1,6),mat(0x26343e));socket.position.set(x,y+6.1,z);parent.add(socket)}
 fixtureSites.forEach((site,i)=>{
  const g=new THREE.Group();g.name="lateral-clamp-"+i;g.position.set(site.anchorX,120,site.z);g.rotation.y=site.side*Math.PI/2;
  g.userData={side:site.side<0?"esquerda":"direita",site:i,role:"lateral-clamp",provenance:"dados de processo / validação humana"};clamps.add(g);
  const shape=new THREE.Shape();shape.moveTo(-59,48);shape.lineTo(59,48);shape.lineTo(59,-27);shape.lineTo(34,-51);shape.lineTo(-34,-51);shape.lineTo(-59,-27);shape.closePath();
  const body=new THREE.Mesh(new THREE.ExtrudeGeometry(shape,{depth:22,bevelEnabled:true,bevelSize:1.4,bevelThickness:1.4,bevelSegments:1}),dark);body.rotation.x=-Math.PI/2;body.castShadow=true;body.receiveShadow=true;g.add(body);
  [-30,30].forEach(j=>{box(g,45,28,30,j,23,-33,supportMat);for(let y=12;y<=32;y+=5)box(g,42,1.6,2,j,y,-49,metal);socketBolt(g,j,29,10)});
  box(g,5,24,80,0,12,0,steel);box(g,112,6,20,0,1,14,steel);
 });
 strapClamps=new THREE.Group();strapClamps.name="top-end-clamps";scene.add(strapClamps);
 fixtureSites.forEach((site,i)=>{
  const g=new THREE.Group();g.name="top-clamp-"+i;g.position.set(site.anchorX,120,site.z);if(site.side<0)g.rotation.y=Math.PI;
  g.userData={site:i,role:"top-clamp",provenance:"dados de processo / validação humana"};strapClamps.add(g);
  box(g,170,22,58,-22,209,0,dark);
  // Heel supports the outer tail; the four load supports are under the piece.
  box(g,32,188,58,48,104,0,dark);box(g,144,10,64,0,5,0,steel);
  const rod=new THREE.Mesh(new THREE.CylinderGeometry(8,8,230,16),metal);rod.position.set(-12,115,0);g.add(rod);
  for(let h=15;h<230;h+=7){const ring=new THREE.Mesh(new THREE.TorusGeometry(8,.6,3,12),steel);ring.rotation.x=Math.PI/2;ring.position.set(-12,h,0);g.add(ring)}
  const washer=new THREE.Mesh(new THREE.CylinderGeometry(17,17,4,24),steel);washer.position.set(-12,222,0);g.add(washer);socketBolt(g,-12,230,0);
  const toe=new THREE.Mesh(new THREE.BoxGeometry(42,10,50),steel);toe.name="top-contact";toe.position.set(-82,193,0);toe.castShadow=true;g.add(toe);
 });
 // Garras por dentro: barra com rasgo, parafuso e porca (foto IMG_9422), em posições fora dos percursos (fixture.inner_clamps).
 innerClamps=new THREE.Group();innerClamps.name="inner-clamps";scene.add(innerClamps);
 const inner=PROCESS_CONFIG.fixture.inner_clamps,strap=inner.strap_mm;
 inner.coordinates_mm.forEach((site,i)=>{
  const g=new THREE.Group();g.name="inner-clamp-"+i;g.position.set(site.x,0,-site.y);
  g.userData={site:i,role:"inner-clamp",provenance:inner.provenance};innerClamps.add(g);
  const bar=new THREE.Shape();bar.moveTo(-strap.length/2,-strap.width/2);bar.lineTo(strap.length/2,-strap.width/2);bar.lineTo(strap.length/2,strap.width/2);bar.lineTo(-strap.length/2,strap.width/2);bar.closePath();
  const slot=new THREE.Path();slot.absarc(-45,0,10,Math.PI/2,Math.PI*1.5,false);slot.absarc(45,0,10,Math.PI*1.5,Math.PI/2,false);bar.holes.push(slot);
  const body=new THREE.Mesh(new THREE.ExtrudeGeometry(bar,{depth:strap.thickness,bevelEnabled:true,bevelSize:1.5,bevelThickness:1.5,bevelSegments:1}),dark);body.rotation.x=-Math.PI/2;body.castShadow=true;body.receiveShadow=true;g.add(body);
  const rod=new THREE.Mesh(new THREE.CylinderGeometry(8,8,1,16),metal);rod.name="inner-stud";g.add(rod);
  const washer=new THREE.Mesh(new THREE.CylinderGeometry(17,17,4,24),steel);washer.position.y=strap.thickness+2;g.add(washer);
  const nut=new THREE.Mesh(new THREE.CylinderGeometry(14,14,16,6),metal);nut.position.y=strap.thickness+12;nut.castShadow=true;g.add(nut);
 });
 return {table,machine,supports,clamps,strapClamps,innerClamps,materials:{metal,steel,blue,dark,caseMat,supportMat}};
}
return {build};
})();
