const fs = require('fs');
const path = require('path');

const svgPath = path.join(__dirname, '../../../client/public/favicon.svg');
const publicDir = path.join(__dirname, '../../../client/public');

async function main() {
  try {
    console.log('📖 Reading favicon.svg...');
    const svgContent = fs.readFileSync(svgPath, 'utf8');
    
    // Extract base64 image data from favicon.svg
    const match = svgContent.match(/xlink:href="data:image\/jpeg;base64,([^"]+)"/);
    if (!match) {
      console.error('❌ Could not find base64 image inside favicon.svg');
      process.exit(1);
    }
    
    const base64Data = match[1];
    const imgBuffer = Buffer.from(base64Data, 'base64');
    
    console.log('✅ Successfully extracted base64 image data.');
    
    let Canvas;
    try {
      Canvas = require('canvas');
      const { loadImage, createCanvas } = Canvas;
      const img = await loadImage(imgBuffer);
      
      // Generate 192x192
      const canvas192 = createCanvas(192, 192);
      const ctx192 = canvas192.getContext('2d');
      ctx192.drawImage(img, 0, 0, 192, 192);
      fs.writeFileSync(path.join(publicDir, 'icon-192.png'), canvas192.toBuffer('image/png'));
      console.log('✅ Generated icon-192.png');
      
      // Generate 512x512
      const canvas512 = createCanvas(512, 512);
      const ctx512 = canvas512.getContext('2d');
      ctx512.drawImage(img, 0, 0, 512, 512);
      fs.writeFileSync(path.join(publicDir, 'icon-512.png'), canvas512.toBuffer('image/png'));
      console.log('✅ Generated icon-512.png');
      
      console.log('🎉 PWA Icons generated successfully!');
    } catch (e) {
      console.warn('⚠️ node-canvas failed or is not available, writing direct files as fallback:', e.message);
      // Write fallback files directly (modern browsers handle resizing of any-size images gracefully if needed)
      fs.writeFileSync(path.join(publicDir, 'icon-192.png'), imgBuffer);
      fs.writeFileSync(path.join(publicDir, 'icon-512.png'), imgBuffer);
      console.log('✅ Wrote fallback icon files directly!');
      return;
    }
  } catch (error) {
    console.error('❌ Failed to generate PWA icons:', error);
  }
}

main();
