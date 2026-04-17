const fs = require('fs-extra');
const path = require('path');
const xlsx = require('xlsx');
const { chromium } = require('playwright');
const envConfig = require('./env.config');
const os = require('os');

const chromeExePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

function getEnvArg() {
  const envArg = process.argv.find(a => a.startsWith('--env='));
  if (envArg) return envArg.split('=')[1].toUpperCase();
  return envConfig.DEFAULT_ENV?.toUpperCase() || 'DEV';
}

function getAppUrl(env) {
  switch (env) {
    case 'QA':
      return envConfig.APP_URL_QA;
    case 'STAGE':
      return envConfig.APP_URL_STAGE;
    case 'PROD':
      return envConfig.APP_URL_PROD;
    default:
      return envConfig.APP_URL_DEV;
  }
}

function waitForContextClose(context) {
  return new Promise(resolve => {
    context.on('close', () => {
      console.log('Browser context closed');
      resolve();
    });
  });
}

async function cleanChromeRestoreFiles(profileDir) {
  const restoreFiles = [
    'Last Session',
    'Last Tabs',
    'Current Session',
    'Current Tabs',
    'Preferences'
  ];

  const sessionsDir = path.join(profileDir, 'Sessions');

  if (await fs.pathExists(sessionsDir)) {
    try {
      await fs.remove(sessionsDir);
      console.log(`Removed Sessions directory`);
    } catch (err) {
      console.warn(`Failed to remove Sessions directory:`, err);
    }
  }

  for (const fileName of restoreFiles) {
    const filePath = path.join(profileDir, fileName);
    if (await fs.pathExists(filePath)) {
      try {
        await fs.remove(filePath);
        console.log(`Removed restore file: ${fileName}`);
      } catch (err) {
        console.warn(`Failed to remove restore file ${fileName}:`, err);
      }
    }
  }
}

(async () => {
  try {
    const env = getEnvArg();
    const APP_URL = getAppUrl(env);
    console.log(`Running tests on environment: ${env}, URL: ${APP_URL}`);

    const excelFile = path.resolve(__dirname, 'deviceList.xlsx');
    const jsonPath = path.resolve(__dirname, 'deviceDescriptorsSource.json');

    if (!fs.existsSync(excelFile)) {
      throw new Error(`Excel file missing: ${excelFile}`);
    }
    if (!fs.existsSync(jsonPath)) {
      throw new Error(`Device descriptors JSON missing: ${jsonPath}`);
    }

    const workbook = xlsx.readFile(excelFile);
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const rows = xlsx.utils.sheet_to_json(sheet);

    const devicesToTest = rows.filter(row => {
      const testKey = Object.keys(row).find(k => k.toLowerCase().includes('test'));
      if (!testKey) return false;
      return String(row[testKey]).trim().toLowerCase() === 'yes';
    });

    if (devicesToTest.length === 0) {
      throw new Error('No devices marked with Test=Yes in Excel');
    }

    const deviceKey = Object.keys(rows[0]).find(k => k.toLowerCase().includes('device'));
    if (!deviceKey) throw new Error('Device column not found in Excel');

    const devicesJson = JSON.parse(fs.readFileSync(jsonPath, 'utf-8'));

    const contexts = [];

    for (const deviceEntry of devicesToTest) {
      const deviceName = deviceEntry[deviceKey];
      if (!devicesJson[deviceName]) {
        console.warn(`Skipping unknown device: ${deviceName}`);
        continue;
      }
      const device = devicesJson[deviceName];

      const userDataDir = path.join(__dirname, `CopyProfile/chromeProfile_${deviceName.replace(/\W+/g, '_')}`);

      if (await fs.pathExists(userDataDir)) {
        console.log(`Removing existing profile folder for device: ${deviceName}`);
        await fs.remove(userDataDir);
      }

      console.log(`Creating empty profile folder '${userDataDir}' for device: ${deviceName}`);
      await fs.mkdir(userDataDir, { recursive: true });

      await cleanChromeRestoreFiles(userDataDir);  // Mostly no-op but safe

      const context = await chromium.launchPersistentContext(userDataDir, {
        executablePath: chromeExePath,
        headless: false,
        viewport: device.viewport,
        userAgent: device.userAgent,
        deviceScaleFactor: device.deviceScaleFactor,
        isMobile: device.isMobile,
        hasTouch: device.hasTouch,
        ignoreHTTPSErrors: true,
        args: [
          '--no-first-run',
          '--no-default-browser-check',
          '--disable-session-crashed-bubble',
          '--disable-background-networking',
          '--no-session-restore',
          '--start-maximized',
        ],
      });

      // Add script to prepend device name to title on every page load:
      await context.addInitScript((deviceName) => {
        const prependTitle = () => {
          document.title = `[${deviceName}] - ` + document.title;
        };
        window.addEventListener('DOMContentLoaded', prependTitle);
        prependTitle();
      }, deviceName);

      contexts.push(context);

      const [page] = context.pages().length ? context.pages() : [await context.newPage()];

      try {
        console.log(`Navigating to ${APP_URL} on device '${deviceName}'`);
        await page.goto(APP_URL, { waitUntil: 'networkidle', timeout: 60000 });
        console.log(`Page loaded on device '${deviceName}'`);
      } catch (error) {
        console.error(`Failed to load page on device '${deviceName}':`, error);
      }
    }

    console.log(`${contexts.length} browser contexts launched. Waiting for manual close or timeout (30 minutes)...`);

    const closePromises = contexts.map(ctx => waitForContextClose(ctx));

    await Promise.race([
      Promise.all(closePromises),
      new Promise(resolve => setTimeout(resolve, 30 * 60 * 1000)) // 30 minutes
    ]);

    console.log('Closing remaining browser contexts...');
    for (const ctx of contexts) {
      try {
        await ctx.close();
      } catch (e) {
        // Ignore errors if already closed
      }
    }

    console.log('All browser contexts closed. Exiting process.');
    process.exit(0);

  } catch (err) {
    console.error('Error:', err);
    process.exit(1);
  }
})();