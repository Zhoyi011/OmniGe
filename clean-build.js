// clean-build.js
import fs from 'fs';
import path from 'path';

console.log('🧹 [Clean] Starting clean-up of build directories...');

const dirsToClean = [
  path.resolve('dist'),
  path.resolve('android/app/build'),
  path.resolve('android/app/src/main/assets/public'),
  path.resolve('android/app/src/main/assets/capacitor.config.json')
];

dirsToClean.forEach((dir) => {
  try {
    if (fs.existsSync(dir)) {
      const stats = fs.statSync(dir);
      if (stats.isDirectory()) {
        fs.rmSync(dir, { recursive: true, force: true });
        console.log(`✅ [Clean] Successfully removed directory: ${dir}`);
      } else {
        fs.unlinkSync(dir);
        console.log(`✅ [Clean] Successfully removed file: ${dir}`);
      }
    } else {
      console.log(`ℹ️ [Clean] Path does not exist (skipping): ${dir}`);
    }
  } catch (err) {
    console.error(`❌ [Clean] Error cleaning path ${dir}:`, err.message);
  }
});

console.log('✨ [Clean] Clean-up completed!');
