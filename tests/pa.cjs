const {chromium}=require('playwright')
module.exports=()=>chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined})
