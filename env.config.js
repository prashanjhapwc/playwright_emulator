module.exports = {
  APP_URL_DEV: 'https://dev.commercialhub.us.pwc.com/',
  APP_URL_QA: 'https://qa.commercialhub.us.pwc.com/',
  APP_URL_STAGE: 'https://stg.commercialhub.pwc.com/',
  APP_URL_PROD: 'https://commercialhub.us.pwc.com/',
  DEFAULT_ENV: 'QA',
};


/* Steps to prepare:

npm install playright@latest
Clone GIT - https://github.com/microsoft/playwright.git
npm install xlsx
npm install fs-extra   // for multi device

Keep below listed files in the tests folder -

1. env.config.js
2. deviceList.xlsx 
3. DeviceEmulator.js
4. deviceDescriptorsSource.json

Below are the commands to run - 

node Multi-Device-name_Emulator.js --env=DEV
node Multi-Device-name_Emulator.js --env=QA
node Multi-Device-name_Emulator.js --env=STAGE
node Multi-Device-name_Emulator.js --env=PROD
 */