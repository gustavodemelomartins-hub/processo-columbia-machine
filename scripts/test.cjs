const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
process.chdir(path.resolve(__dirname,'..'));
for(const folder of ['artifacts/screens','artifacts/reports'])fs.mkdirSync(folder,{recursive:true});
const units=['scripts/test_storage.cjs','tests/unit/test_tool_length_domain.cjs','tests/unit/test_tooling_domain.cjs','tests/unit/test_insert_domain.cjs','tests/unit/test_progress_domain.cjs','tests/unit/test_tool_work_domain.cjs','tests/unit/test_journey_domain.cjs','tests/unit/test_fanuc_interpreter.cjs','tests/unit/test_cavity_resume.cjs','tests/unit/test_tool_change_stop.cjs','tests/unit/test_program_lineage.cjs','tests/unit/test_plan_quality_domain.cjs','tests/unit/test_physical_cavities.cjs','tests/unit/test_inprocess_demo.cjs','tests/unit/test_inprocess_calibration.cjs','tests/unit/test_facing_multipass.cjs','tests/unit/test_quality_mapping_migration.cjs','tests/unit/test_process_domain.cjs'];
const slowUnits=['tests/unit/test_simulador_oracle.cjs'];
const browsers=['tests/browser/verify_facing_time.cjs','tests/browser/verify_stage_status.cjs','tests/browser/verify_simple_workflow.cjs','tests/browser/verify_inprocess.cjs','tests/browser/verify_progress_study.cjs','tests/browser/verify_tool_work.cjs','tests/browser/verify_journey.cjs','tests/browser/verify_simulador.cjs','tests/browser/verify_retomada.cjs','tests/browser/verify_parada_programada.cjs','tests/browser/verify_apresentacao.cjs','tests/browser/verify_cnc_desktop.cjs','tests/browser/verify_process_cnc.cjs','tests/browser/verify_processos.cjs','tests/browser/verify_simulador_integrado.cjs','tests/browser/verify_retomar_parada.cjs'];
for(const file of [...units,...(process.argv.includes('--unit')?[]:[...slowUnits,...browsers])]){
 console.log('\nValidando '+file);const r=spawnSync(process.execPath,[file],{stdio:'inherit',env:process.env});if(r.status!==0)process.exit(r.status||1);
}
console.log('\nTodas as verificações selecionadas passaram.');
