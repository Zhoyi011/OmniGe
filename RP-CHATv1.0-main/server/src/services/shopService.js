// server/src/services/shopService.js
const User = require('../models/User');
const Persona = require('../models/Persona');
const ShopItem = require('../models/ShopItem');
const ActivePersona = require('../models/ActivePersona');
const GiftRecord = require('../models/GiftRecord');
const DiamondService = require('./diamondService');
const { emitToUser } = require('../utils/socketHelper');

class ShopService {
  constructor() {
    this.getShopItems = this.getShopItems.bind(this);
    this.getShopItemById = this.getShopItemById.bind(this);
    this.buyItem = this.buyItem.bind(this);
    this.equipItem = this.equipItem.bind(this);
    this.unequipItem = this.unequipItem.bind(this);
    this.getMyItems = this.getMyItems.bind(this);
    this.getMyEquipped = this.getMyEquipped.bind(this);
    this.giftItem = this.giftItem.bind(this);
    this.getReceivedGifts = this.getReceivedGifts.bind(this);
    this.getSentGifts = this.getSentGifts.bind(this);
  }

  /**
   * 获取所有商品列表（可按类型筛选）
   */
  async getShopItems(type) {
    const query = { isActive: true };
    if (type) query.type = type;
    return await ShopItem.find(query).sort({ rarity: 1, price: 1 });
  }

  /**
   * 获取单件商品详情
   */
  async getShopItemById(itemId) {
    const item = await ShopItem.findById(itemId);
    if (!item) {
      const err = new Error('商品不存在');
      err.statusCode = 404;
      throw err;
    }
    return item;
  }

  /**
   * 购买商品（允许重复多次购买，增加数量）
   */
  async buyItem(userId, itemId) {
    const user = await User.findById(userId);
    if (!user) {
      const err = new Error('用户不存在');
      err.statusCode = 404;
      throw err;
    }

    const item = await ShopItem.findById(itemId);
    if (!item) {
      const err = new Error('商品不存在');
      err.statusCode = 404;
      throw err;
    }

    if (!item.isActive) {
      const err = new Error('商品已下架');
      err.statusCode = 400;
      throw err;
    }

    // 扣除货币：优先通过 DiamondService 统一划扣钻石账单；如果是金币则直接扣除
    if (item.currency === 'diamonds') {
      await DiamondService.deductDiamonds(userId, item.price, false, 'shop_buy', item._id, `购买商品: ${item.name}`);
    } else {
      if ((user.coins || 0) < item.price) {
        const err = new Error('金币不足');
        err.statusCode = 400;
        throw err;
      }
      user.coins -= item.price;
      await user.save();
    }

    // 重新获取用户最新余额数据
    const updatedUser = await User.findById(userId);

    // 将商品增加至背包（addItem 方法已包含对同类物品的 quantity 自增逻辑）
    await updatedUser.addItem({
      itemId: item._id.toString(),
      itemType: item.type,
      name: item.name,
      description: item.description,
      quantity: 1,
      equipped: false
    });

    const totalDiamonds = updatedUser.getTotalDiamonds ? updatedUser.getTotalDiamonds() : ((updatedUser.paidDiamonds || 0) + (updatedUser.freeDiamonds || 0));

    return {
      success: true,
      message: `成功购买 ${item.name}`,
      diamonds: totalDiamonds,
      paidDiamonds: updatedUser.paidDiamonds || 0,
      freeDiamonds: updatedUser.freeDiamonds || 0,
      coins: updatedUser.coins || 0
    };
  }

  /**
   * 装备物品
   * - 如果是头像框 (avatarFrame)，属于角色专用消耗道具：
   *   必须传入 personaId，检查数量 > 0，消耗 1 个数量并绑定至指定 Persona。
   * - 如果是其他全局装备（戒指、结伴卡等），更新用户与 Persona 的装备状态。
   */
  async equipItem(userId, { itemId, inventoryId, personaId }) {
    const user = await User.findById(userId);
    if (!user) {
      const err = new Error('用户不存在');
      err.statusCode = 404;
      throw err;
    }

    const item = user.inventory.find(i =>
      (itemId && i.itemId === itemId) ||
      (inventoryId && i._id.toString() === inventoryId) ||
      (itemId && i._id.toString() === itemId)
    );

    if (!item) {
      const err = new Error('物品不存在');
      err.statusCode = 404;
      throw err;
    }

    if (!item.quantity || item.quantity < 1) {
      const err = new Error('该道具数量不足');
      err.statusCode = 400;
      throw err;
    }

    // 头像框类型判定
    const isAvatarFrame = item.itemType === 'avatarFrame' || item.itemType === 'avatar_frame';

    if (isAvatarFrame) {
      if (!personaId) {
        const err = new Error('请选择要应用头像框的角色');
        err.statusCode = 400;
        throw err;
      }

      // 消耗 1 个头像框道具
      item.quantity -= 1;
      if (item.quantity <= 0) {
        user.inventory = user.inventory.filter(i => i._id.toString() !== item._id.toString());
      }
      user.markModified('inventory');
      await user.save();

      // 绑定到指定角色上 (直接覆盖)
      await Persona.updateOne(
        { _id: personaId, userId },
        { $set: { 'equipped.avatarFrame': item.itemId } }
      );

      return {
        success: true,
        message: '已对该角色成功使用头像框（消耗 1 个头像框道具）',
        equippedItems: user.equippedItems,
        inventory: user.inventory
      };
    }

    // 非头像框装备
    await user.equipItem(item.itemId);

    const updateObj = {};
    if (item.itemType === 'ring') {
      updateObj['equipped.ring'] = item.itemId;
    } else if (item.itemType === 'relationshipCard' || item.itemType === 'relationship_card') {
      updateObj['equipped.relationshipCard'] = item.itemId;
    }

    if (Object.keys(updateObj).length > 0) {
      if (personaId) {
        await Persona.updateOne({ _id: personaId, userId }, { $set: updateObj });
      } else {
        await Persona.updateMany({ userId }, { $set: updateObj });
      }
    }

    return {
      success: true,
      message: '装备成功',
      equippedItems: user.equippedItems,
      inventory: user.inventory
    };
  }

  /**
   * 卸下装备
   */
  async unequipItem(userId, { itemType, inventoryId, itemId, personaId }) {
    const user = await User.findById(userId);
    if (!user) {
      const err = new Error('用户不存在');
      err.statusCode = 404;
      throw err;
    }

    let type = itemType;
    const item = user.inventory.find(i =>
      (inventoryId && i._id.toString() === inventoryId) ||
      (itemId && i.itemId === itemId) ||
      (itemId && i._id.toString() === itemId) ||
      (type && i.itemType === type && i.equipped)
    );

    if (item) {
      type = item.itemType;
      item.equipped = false;
    }

    if (type && user.equippedItems && user.equippedItems[type]) {
      user.equippedItems[type] = '';
    }

    await user.save();

    // 卸下指定角色或所有角色的装备（头像框卸下后设为 null）
    if (type || itemType) {
      const activeType = type || itemType;
      const updateObj = {};
      if (activeType === 'avatarFrame' || activeType === 'avatar_frame') {
        updateObj['equipped.avatarFrame'] = null;
      } else if (activeType === 'ring') {
        updateObj['equipped.ring'] = null;
      } else if (activeType === 'relationshipCard' || activeType === 'relationship_card') {
        updateObj['equipped.relationshipCard'] = null;
      }

      if (Object.keys(updateObj).length > 0) {
        if (personaId) {
          await Persona.updateOne({ _id: personaId, userId }, { $set: updateObj });
        } else {
          await Persona.updateMany({ userId }, { $set: updateObj });
        }
      }
    }

    return {
      success: true,
      message: '已卸下',
      equippedItems: user.equippedItems,
      inventory: user.inventory
    };
  }

  /**
   * 获取我的背包物品列表（带商品明细关联）
   */
  async getMyItems(userId) {
    const user = await User.findById(userId);
    if (!user) {
      const err = new Error('用户不存在');
      err.statusCode = 404;
      throw err;
    }

    const itemsWithDetails = await Promise.all(
      (user.inventory || []).map(async (invItem) => {
        const shopItem = await ShopItem.findById(invItem.itemId);
        return {
          _id: invItem._id,
          itemId: invItem.itemId,
          itemType: invItem.itemType,
          name: invItem.name || (shopItem ? shopItem.name : ''),
          itemName: invItem.name || (shopItem ? shopItem.name : ''),
          description: invItem.description || (shopItem ? shopItem.description : ''),
          quantity: invItem.quantity || 1,
          equipped: !!invItem.equipped,
          isEquipped: !!invItem.equipped,
          itemImage: shopItem ? shopItem.image : '',
          shopItem
        };
      })
    );

    return itemsWithDetails;
  }

  /**
   * 获取当前已装备的物品
   */
  async getMyEquipped(userId) {
    const user = await User.findById(userId);
    if (!user) {
      const err = new Error('用户不存在');
      err.statusCode = 404;
      throw err;
    }

    const equipped = {};
    for (const [type, itemId] of Object.entries(user.equippedItems || {})) {
      if (itemId) {
        const shopItem = await ShopItem.findById(itemId);
        if (shopItem) {
          equipped[type] = shopItem;
        }
      }
    }

    return equipped;
  }

  /**
   * 赠送商品给好友
   */
  async giftItem(fromUserId, { toPersonaId, itemId, message }) {
    const active = await ActivePersona.findOne({ userId: fromUserId }).populate('personaId');
    if (!active || !active.personaId) {
      const err = new Error('请先选择一个角色');
      err.statusCode = 400;
      throw err;
    }
    const fromPersona = active.personaId;

    const toPersona = await Persona.findById(toPersonaId);
    if (!toPersona) {
      const err = new Error('接收角色不存在');
      err.statusCode = 404;
      throw err;
    }

    const item = await ShopItem.findById(itemId);
    if (!item) {
      const err = new Error('商品不存在');
      err.statusCode = 404;
      throw err;
    }
    if (!item.isGiftable) {
      const err = new Error('该商品不可赠送');
      err.statusCode = 400;
      throw err;
    }

    const user = await User.findById(fromUserId);
    const itemIndex = user.inventory.findIndex(i => i.itemId === itemId);
    if (itemIndex === -1 || user.inventory[itemIndex].quantity < 1) {
      const err = new Error('你没有该商品，请先购买');
      err.statusCode = 400;
      throw err;
    }

    // 从赠送者背包中扣减数量
    if (user.inventory[itemIndex].quantity > 1) {
      user.inventory[itemIndex].quantity -= 1;
    } else {
      user.inventory.splice(itemIndex, 1);
    }
    user.markModified('inventory');
    await user.save();

    // 增加至接收者背包
    const receiver = await User.findById(toPersona.userId);
    if (!receiver) {
      const err = new Error('接收者用户不存在');
      err.statusCode = 404;
      throw err;
    }

    await receiver.addItem({
      itemId: item._id.toString(),
      itemType: item.type,
      name: item.name,
      description: item.description,
      quantity: 1,
      equipped: false
    });

    // 创建赠礼记录
    const giftRecord = new GiftRecord({
      fromPersonaId: fromPersona._id,
      fromUserId,
      toPersonaId: toPersona._id,
      toUserId: toPersona.userId,
      itemId: item._id,
      itemName: item.name,
      itemType: item.type,
      diamondCost: item.price,
      guardValue: item.guardValue || item.price,
      message: message || '',
      status: 'completed'
    });
    await giftRecord.save();

    // 增加接收者的守护值
    if (typeof toPersona.addGuardianValue === 'function') {
      await toPersona.addGuardianValue(item.guardValue || item.price);
    }

    // 发送 Socket 通知
    emitToUser(toPersona.userId.toString(), 'gift-received', {
      giftId: giftRecord._id,
      fromPersonaId: fromPersona._id,
      fromPersonaName: fromPersona.displayName || fromPersona.name,
      fromPersonaAvatar: fromPersona.avatar,
      itemName: item.name,
      itemImage: item.image,
      guardValue: item.guardValue || item.price,
      message: message || '',
      timestamp: giftRecord.createdAt
    });

    return {
      success: true,
      message: `成功赠送 ${item.name} 给 ${toPersona.displayName || toPersona.name}`,
      guardValue: item.guardValue || item.price,
      data: giftRecord
    };
  }

  /**
   * 获取收到的礼物列表
   */
  async getReceivedGifts(userId, { page = 1, limit = 20 } = {}) {
    const parsedPage = Math.max(1, parseInt(page) || 1);
    const parsedLimit = Math.min(Math.max(1, parseInt(limit) || 20), 100);
    const skip = (parsedPage - 1) * parsedLimit;

    const gifts = await GiftRecord.find({ toUserId: userId })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parsedLimit)
      .populate('fromPersonaId', 'name displayName avatar')
      .populate('itemId', 'name image');

    const total = await GiftRecord.countDocuments({ toUserId: userId });

    return {
      gifts,
      total,
      page: parsedPage,
      totalPages: Math.ceil(total / parsedLimit)
    };
  }

  /**
   * 获取送出的礼物列表
   */
  async getSentGifts(userId, { page = 1, limit = 20 } = {}) {
    const parsedPage = Math.max(1, parseInt(page) || 1);
    const parsedLimit = Math.min(Math.max(1, parseInt(limit) || 20), 100);
    const skip = (parsedPage - 1) * parsedLimit;

    const gifts = await GiftRecord.find({ fromUserId: userId })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parsedLimit)
      .populate('toPersonaId', 'name displayName avatar')
      .populate('itemId', 'name image');

    const total = await GiftRecord.countDocuments({ fromUserId: userId });

    return {
      gifts,
      total,
      page: parsedPage,
      totalPages: Math.ceil(total / parsedLimit)
    };
  }
}

module.exports = new ShopService();
