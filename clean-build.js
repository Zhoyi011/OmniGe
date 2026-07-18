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
    
    // Robust brace matching function to remove the buildscript { ... } block
    function removeBraceBlock(str, keyword) {
      const index = str.indexOf(keyword);
      if (index === -1) return str;
      
      let braceCount = 0;
      let started = false;
      let endIndex = -1;
      
      for (let i = index; i < str.length; i++) {
        if (str[i] === '{') {
          braceCount++;
          started = true;
        } else if (str[i] === '}') {
          braceCount--;
        }
        
        if (started && braceCount === 0) {
          endIndex = i;
          break;
        }
      }
      
      if (endIndex !== -1) {
        return str.substring(0, index) + str.substring(endIndex + 1);
      }
      return str;
    }
    
    // Remove the buildscript block entirely to prevent duplicate classpath conflicts in Gradle 8
    content = removeBraceBlock(content, 'buildscript');
    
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
