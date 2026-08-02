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
    const correctContent = `ext {
    junitVersion = project.hasProperty('junitVersion') ? rootProject.ext.junitVersion : '4.13.2'
    androidxAppCompatVersion = project.hasProperty('androidxAppCompatVersion') ? rootProject.ext.androidxAppCompatVersion : '1.6.1'
    androidxJunitVersion = project.hasProperty('androidxJunitVersion') ? rootProject.ext.androidxJunitVersion : '1.1.5'
    androidxEspressoCoreVersion = project.hasProperty('androidxEspressoCoreVersion') ? rootProject.ext.androidxEspressoCoreVersion : '3.5.1'
}

apply plugin: 'com.android.library'

android {
    namespace "com.codetrixstudio.capacitor.GoogleAuth.capacitorgoogleauth"
    compileSdk project.hasProperty('compileSdkVersion') ? rootProject.ext.compileSdkVersion : 34
    defaultConfig {
        minSdkVersion project.hasProperty('minSdkVersion') ? rootProject.ext.minSdkVersion : 22
        targetSdkVersion project.hasProperty('targetSdkVersion') ? rootProject.ext.targetSdkVersion : 34
        versionCode 1
        versionName "1.0"
        testInstrumentationRunner "android.support.test.runner.AndroidJUnitRunner"
    }
    buildTypes {
        release {
            minifyEnabled false
            proguardFiles getDefaultProguardFile('proguard-android.txt'), 'proguard-rules.pro'
        }
    }
    lintOptions {
        abortOnError false
    }
    compileOptions {
        targetCompatibility JavaVersion.VERSION_17
        sourceCompatibility JavaVersion.VERSION_17
    }
}

repositories {
    google()
    mavenCentral()
}

dependencies {
    implementation fileTree(dir: 'libs', include: ['*.jar'])
    implementation project(':capacitor-android')
    implementation "androidx.appcompat:appcompat:$androidxAppCompatVersion"
    testImplementation "junit:junit:$junitVersion"
    androidTestImplementation "androidx.test.ext:junit:$androidxJunitVersion"
    androidTestImplementation "androidx.test.espresso:espresso-core:$androidxEspressoCoreVersion"
    implementation 'com.google.android.gms:play-services-auth:18.+'
}
`;
    fs.writeFileSync(pluginGradlePath, correctContent, 'utf8');
    console.log('✅ [Patch] Successfully patched capacitor-google-auth build.gradle for Gradle 8/9 compatibility!');
  } else {
    console.log('ℹ️ [Patch] capacitor-google-auth build.gradle not found, skipping patch.');
  }
} catch (err) {
  console.error('❌ [Patch] Error patching capacitor-google-auth:', err.message);
}

console.log('✨ [Clean] Clean-up completed!');
