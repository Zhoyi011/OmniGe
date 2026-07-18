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

// 🔧 [Patch] Patching Capacitor Google Auth plugin build.gradle for Gradle 8/9 compatibility
const pluginGradlePath = path.resolve('node_modules/@codetrix-studio/capacitor-google-auth/android/build.gradle');
try {
  if (fs.existsSync(pluginGradlePath)) {
    let content = fs.readFileSync(pluginGradlePath, 'utf8');
    
    // Remove the buildscript block entirely to prevent duplicate classpath conflicts in Gradle 8
    const buildscriptRegex = /buildscript\s*\{[\s\S]*?\}\s*\n/g;
    content = content.replace(buildscriptRegex, '');
    
    // Replace any remaining jcenter() references with mavenCentral()
    content = content.replace(/jcenter\(\)/g, 'mavenCentral()');
    
    fs.writeFileSync(pluginGradlePath, content, 'utf8');
    console.log('✅ [Patch] Successfully patched capacitor-google-auth build.gradle for Gradle 8/9 compatibility!');
  } else {
    console.log('ℹ️ [Patch] capacitor-google-auth build.gradle not found, skipping patch.');
  }
} catch (err) {
  console.error('❌ [Patch] Error patching capacitor-google-auth:', err.message);
}

console.log('✨ [Clean] Clean-up completed!');
