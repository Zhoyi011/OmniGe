// server/src/services/emojiService.js
const UserEmoji = require('../models/UserEmoji');
const EmojiCategory = require('../models/EmojiCategory');
const cloudinary = require('cloudinary').v2;

// Cloudinary 配置
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

/**
 * 获取用户的分类列表及未分类表情数
 */
async function getCategories(userId) {
  const categories = await EmojiCategory.find({ userId })
    .sort({ order: 1, createdAt: 1 });

  const uncategorizedCount = await UserEmoji.countDocuments({
    userId,
    categoryId: null,
    isBanned: false
  });

  return { categories, uncategorizedCount };
}

/**
 * 创建新分类
 */
async function createCategory(userId, name) {
  const trimmedName = (name || '').trim();
  if (!trimmedName) {
    throw new Error('分组名称不能为空');
  }
  if (trimmedName.length > 20) {
    throw new Error('分组名称不能超过20个字符');
  }

  const existing = await EmojiCategory.findOne({ userId, name: trimmedName });
  if (existing) {
    throw new Error('分组名称已存在');
  }

  const category = new EmojiCategory({
    userId,
    name: trimmedName
  });

  await category.save();
  return category;
}

/**
 * 更新分类名称
 */
async function updateCategory(userId, categoryId, name) {
  const category = await EmojiCategory.findOne({ _id: categoryId, userId });
  if (!category) {
    throw new Error('分组不存在');
  }

  const trimmedName = (name || '').trim();
  if (trimmedName) {
    if (trimmedName.length > 20) {
      throw new Error('分组名称不能超过20个字符');
    }
    category.name = trimmedName;
  }

  await category.save();
  return category;
}

/**
 * 删除分类并将分类内的表情设为未分类
 */
async function deleteCategory(userId, categoryId) {
  const category = await EmojiCategory.findOne({ _id: categoryId, userId });
  if (!category) {
    throw new Error('分组不存在');
  }

  await UserEmoji.updateMany(
    { userId, categoryId: category._id },
    { categoryId: null }
  );

  await category.deleteOne();
  return { message: '分组已删除' };
}

/**
 * 保存单个上传表情记录
 */
async function saveUploadEmoji(userId, emojiData) {
  const count = await UserEmoji.countDocuments({ userId, isBanned: false });
  if (count >= 300) {
    throw new Error('表情已达上限（300张），请删除一些后再上传');
  }

  const { imageUrl, publicId, fileSize, width, height, mimeType, keywords } = emojiData;
  if (!imageUrl || !publicId) {
    throw new Error('缺少必要参数');
  }

  const isGif = mimeType === 'image/gif';

  const emoji = new UserEmoji({
    userId,
    url: imageUrl,
    publicId,
    keywords: keywords || [],
    fileSize: fileSize || 0,
    width: width || 0,
    height: height || 0,
    mimeType,
    isGif
  });

  await emoji.save();

  return {
    id: emoji._id,
    url: emoji.url,
    publicId: emoji.publicId,
    isGif: emoji.isGif,
    keywords: emoji.keywords
  };
}

/**
 * 保存批量上传表情记录
 */
async function saveBatchUploadEmojis(userId, emojisList) {
  if (!emojisList || !Array.isArray(emojisList)) {
    throw new Error('无效的参数');
  }

  if (emojisList.length > 10) {
    throw new Error('单次最多上传10张表情');
  }

  const currentCount = await UserEmoji.countDocuments({ userId, isBanned: false });
  if (currentCount + emojisList.length > 300) {
    throw new Error(`上传后表情数将超过上限（300张），当前已有 ${currentCount} 张，最多可再上传 ${300 - currentCount} 张`);
  }

  const savedEmojis = [];
  for (const emojiData of emojisList) {
    const isGif = emojiData.mimeType === 'image/gif';
    const emoji = new UserEmoji({
      userId,
      url: emojiData.imageUrl,
      publicId: emojiData.publicId,
      keywords: [],
      fileSize: emojiData.fileSize || 0,
      width: emojiData.width || 0,
      height: emojiData.height || 0,
      mimeType: emojiData.mimeType,
      isGif
    });
    await emoji.save();
    savedEmojis.push({
      id: emoji._id,
      url: emoji.url,
      isGif: emoji.isGif
    });
  }

  return { emojis: savedEmojis };
}

/**
 * 分页/分类/排序查询我的表情
 */
async function getMyEmojis(userId, { page = 1, limit = 50, categoryId, sortBy = 'recent' }) {
  const parsedPage = parseInt(page);
  const parsedLimit = parseInt(limit);
  const skip = (parsedPage - 1) * parsedLimit;

  const query = { userId, isBanned: false };
  if (categoryId === 'null') {
    query.categoryId = null;
  } else if (categoryId) {
    query.categoryId = categoryId;
  }

  let sort = {};
  switch (sortBy) {
    case 'recent':
      sort = { createdAt: -1 };
      break;
    case 'favorite':
      sort = { isFavorite: -1, useCount: -1 };
      break;
    case 'most-used':
      sort = { useCount: -1, createdAt: -1 };
      break;
    default:
      sort = { createdAt: -1 };
  }

  const emojis = await UserEmoji.find(query)
    .sort(sort)
    .skip(skip)
    .limit(parsedLimit);

  const total = await UserEmoji.countDocuments(query);

  return {
    emojis,
    total,
    page: parsedPage,
    totalPages: Math.ceil(total / parsedLimit)
  };
}

/**
 * 获取常用表情 (按使用次数降序)
 */
async function getFrequentEmojis(userId) {
  const emojis = await UserEmoji.find({ userId, isBanned: false })
    .sort({ useCount: -1, createdAt: -1 })
    .limit(30);

  return { emojis };
}

/**
 * 获取收藏表情
 */
async function getFavoriteEmojis(userId) {
  const emojis = await UserEmoji.find({
    userId,
    isFavorite: true,
    isBanned: false
  }).sort({ useCount: -1, createdAt: -1 });

  return { emojis };
}

/**
 * 更新表情元数据（分组、关键词、收藏状态）
 */
async function updateEmoji(userId, emojiId, { categoryId, keywords, isFavorite }) {
  const emoji = await UserEmoji.findOne({ _id: emojiId, userId });
  if (!emoji) {
    throw new Error('表情不存在');
  }

  if (categoryId !== undefined) {
    if (categoryId) {
      const category = await EmojiCategory.findOne({ _id: categoryId, userId });
      if (!category) {
        throw new Error('分组不存在');
      }
    }
    emoji.categoryId = categoryId || null;
  }

  if (keywords !== undefined && Array.isArray(keywords)) {
    emoji.keywords = keywords.map(k => k.toLowerCase().trim());
  }

  if (isFavorite !== undefined) {
    emoji.isFavorite = Boolean(isFavorite);
  }

  await emoji.save();
  return emoji;
}

/**
 * 删除单个表情（清理 Cloudinary 图像与 DB 记录）
 */
async function deleteEmoji(userId, emojiId) {
  const emoji = await UserEmoji.findOne({ _id: emojiId, userId });
  if (!emoji) {
    throw new Error('表情不存在');
  }

  if (emoji.publicId) {
    try {
      await cloudinary.uploader.destroy(emoji.publicId);
    } catch (cloudError) {
      console.error('Cloudinary删除失败:', cloudError);
    }
  }

  await emoji.deleteOne();
  return { message: '表情已删除' };
}

/**
 * 批量删除表情
 */
async function batchDeleteEmojis(userId, emojiIds) {
  if (!emojiIds || !Array.isArray(emojiIds) || emojiIds.length === 0) {
    throw new Error('请选择要删除的表情');
  }

  if (emojiIds.length > 50) {
    throw new Error('单次最多删除50张表情');
  }

  const emojis = await UserEmoji.find({
    _id: { $in: emojiIds },
    userId
  });

  for (const emoji of emojis) {
    if (emoji.publicId) {
      try {
        await cloudinary.uploader.destroy(emoji.publicId);
      } catch (e) {
        console.error('Cloudinary删除失败:', emoji.publicId);
      }
    }
  }

  await UserEmoji.deleteMany({
    _id: { $in: emojiIds },
    userId
  });

  return { message: `已删除 ${emojis.length} 张表情` };
}

/**
 * 搜索表情
 */
async function searchEmojis(userId, q, limit = 50) {
  const trimmedQ = (q || '').trim();
  if (!trimmedQ) {
    return { emojis: [] };
  }

  const searchTerm = trimmedQ.toLowerCase();

  const emojis = await UserEmoji.find({
    userId,
    isBanned: false,
    $or: [
      { keywords: { $in: [searchTerm] } },
      { keywords: { $regex: searchTerm, $options: 'i' } }
    ]
  })
    .sort({ useCount: -1 })
    .limit(parseInt(limit));

  return { emojis };
}

/**
 * 举报表情
 */
async function reportEmoji(userId, emojiId) {
  const emoji = await UserEmoji.findById(emojiId);
  if (!emoji) {
    throw new Error('表情不存在');
  }

  if (emoji.userId.toString() === userId) {
    throw new Error('不能举报自己的表情');
  }

  emoji.reportCount += 1;
  if (emoji.reportCount >= 3) {
    emoji.isBanned = true;
  }

  await emoji.save();
  return { message: '举报成功，审核后将处理' };
}

/**
 * 增加表情使用次数
 */
async function incrementEmojiUse(userId, emojiId) {
  await UserEmoji.updateOne(
    { _id: emojiId, userId },
    { $inc: { useCount: 1 } }
  );
  return { success: true };
}

module.exports = {
  getCategories,
  createCategory,
  updateCategory,
  deleteCategory,
  saveUploadEmoji,
  saveBatchUploadEmojis,
  getMyEmojis,
  getFrequentEmojis,
  getFavoriteEmojis,
  updateEmoji,
  deleteEmoji,
  batchDeleteEmojis,
  searchEmojis,
  reportEmoji,
  incrementEmojiUse
};
