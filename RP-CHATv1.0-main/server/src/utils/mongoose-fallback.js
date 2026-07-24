const fs = require('fs');
const path = require('path');

module.exports = function(mongoose) {
  if (mongoose.__isPatchedForFallback) return;
  mongoose.__isPatchedForFallback = true;
  mongoose.__useMockDb = true; // Default to true so startup queries run instantly without hanging

  const dbPath = path.join(__dirname, '../../../db_fallback.json');
  console.log(`📡 [MongoDB Fallback] 配置文件存储路径: ${dbPath}`);

  let dbData = {};
  function loadDb() {
    try {
      if (fs.existsSync(dbPath)) {
        dbData = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
      }
    } catch (e) {
      console.error('❌ [MongoDB Fallback] 加载本地数据库失败:', e);
    }
  }

  function saveDb() {
    try {
      fs.writeFileSync(dbPath, JSON.stringify(dbData, null, 2), 'utf8');
    } catch (e) {
      console.error('❌ [MongoDB Fallback] 写入本地数据库失败:', e);
    }
  }

  loadDb();

  // Patch connect
  const originalConnect = mongoose.connect.bind(mongoose);
  mongoose.connect = async function(uri, options) {
    const mongoUri = uri || process.env.MONGODB_URI;
    if (!mongoUri || mongoUri.includes('your_user') || mongoUri.includes('your_pass') || mongoUri.includes('your_host')) {
      console.warn('⚠️ [MongoDB Fallback] 没有配置有效的 MONGODB_URI，自动启用本地 JSON 内存数据库 fallback！');
      mongoose.__useMockDb = true;
      return Promise.resolve(mongoose);
    }

    try {
      // Force short timeouts for connection attempt to avoid hanging.
      // Also override any longer timeout options passed from app.js.
      const connectOpts = Object.assign({}, options || {}, {
        serverSelectionTimeoutMS: 3000,
        connectTimeoutMS: 3000,
        socketTimeoutMS: 5000,
        bufferCommands: false // Disable buffering so it fails fast
      });

      console.log(`📡 [MongoDB Fallback] 尝试连接真实 MongoDB: ${mongoUri.split('@').pop()} ...`);
      await originalConnect(mongoUri, connectOpts);
      console.log('✅ [MongoDB Fallback] 成功连接到真实 MongoDB！已自动关闭 fallback 模拟数据库。');
      mongoose.__useMockDb = false;
      return mongoose;
    } catch (err) {
      console.error(`❌ [MongoDB Fallback] 真实 MongoDB 连接失败 (${err.message})，继续使用本地 JSON 内存数据库！`);
      mongoose.__useMockDb = true;
      // Resolve successfully to prevent the server from crashing or hanging
      return Promise.resolve(mongoose);
    }
  };

  // Helper matching function
  function matchQuery(doc, query) {
    if (!query) return true;
    
    // Support matching string ID if id or _id is passed as ObjectId
    const getStrValue = (val) => {
      if (val && typeof val === 'object' && val.toString) {
        return val.toString();
      }
      return val;
    };

    for (let key in query) {
      let qVal = query[key];
      let docVal = doc[key];

      if (key === '$or') {
        if (!Array.isArray(qVal)) return false;
        if (!qVal.some(subQ => matchQuery(doc, subQ))) return false;
        continue;
      }
      if (key === '$and') {
        if (!Array.isArray(qVal)) return false;
        if (!qVal.every(subQ => matchQuery(doc, subQ))) return false;
        continue;
      }

      if (qVal && typeof qVal === 'object' && qVal.constructor && qVal.constructor.name === 'Object') {
        let hasOperator = false;
        for (let op in qVal) {
          if (op.startsWith('$')) {
            hasOperator = true;
            let opVal = qVal[op];
            if (op === '$gt') {
              if (!(new Date(docVal) > new Date(opVal))) return false;
            } else if (op === '$lt') {
              if (!(new Date(docVal) < new Date(opVal))) return false;
            } else if (op === '$gte') {
              if (!(new Date(docVal) >= new Date(opVal))) return false;
            } else if (op === '$lte') {
              if (!(new Date(docVal) <= new Date(opVal))) return false;
            } else if (op === '$ne') {
              if (getStrValue(docVal) === getStrValue(opVal)) return false;
            } else if (op === '$in') {
              if (!Array.isArray(opVal)) return false;
              let arrayVals = opVal.map(v => getStrValue(v));
              if (!arrayVals.includes(getStrValue(docVal))) return false;
            } else if (op === '$nin') {
              if (!Array.isArray(opVal)) return false;
              let arrayVals = opVal.map(v => getStrValue(v));
              if (arrayVals.includes(getStrValue(docVal))) return false;
            } else if (op === '$regex') {
              let options = qVal['$options'] || '';
              let re = new RegExp(opVal, options);
              if (!re.test(String(docVal))) return false;
            }
          }
        }
        if (hasOperator) continue;
      }

      // Direct comparison
      if (getStrValue(docVal) !== getStrValue(qVal)) {
        return false;
      }
    }
    return true;
  }

  // Helper updater function
  function applyUpdate(doc, update) {
    if (!update) return doc;
    let hasOperators = Object.keys(update).some(k => k.startsWith('$'));
    if (!hasOperators) {
      Object.assign(doc, JSON.parse(JSON.stringify(update)));
      return doc;
    }

    if (update.$set) {
      for (let k in update.$set) {
        doc[k] = JSON.parse(JSON.stringify(update.$set[k]));
      }
    }
    if (update.$unset) {
      for (let k in update.$unset) {
        delete doc[k];
      }
    }
    if (update.$inc) {
      for (let k in update.$inc) {
        doc[k] = (Number(doc[k]) || 0) + Number(update.$inc[k]);
      }
    }
    if (update.$push) {
      for (let k in update.$push) {
        if (!Array.isArray(doc[k])) doc[k] = [];
        let pushVal = update.$push[k];
        if (pushVal && pushVal.$each) {
          doc[k].push(...JSON.parse(JSON.stringify(pushVal.$each)));
        } else {
          doc[k].push(JSON.parse(JSON.stringify(pushVal)));
        }
      }
    }
    if (update.$pull) {
      for (let k in update.$pull) {
        if (!Array.isArray(doc[k])) continue;
        let pullVal = update.$pull[k];
        if (pullVal && typeof pullVal === 'object') {
          doc[k] = doc[k].filter(item => !matchQuery(item, pullVal));
        } else {
          doc[k] = doc[k].filter(item => String(item) !== String(pullVal));
        }
      }
    }
    return doc;
  }

  class MockDocument {
    constructor(modelName, data) {
      this.__modelName = modelName;
      Object.assign(this, JSON.parse(JSON.stringify(data || {})));
      if (!this._id) {
        this._id = 'mock_' + Math.random().toString(36).substr(2, 9) + Date.now().toString(36);
      }
      if (!this.createdAt) {
        this.createdAt = new Date().toISOString();
      }
      this.updatedAt = new Date().toISOString();

      // 动态继承并绑定对应 Model Schema 里的所有自定义实例方法
      const realModel = mongoose.models && mongoose.models[modelName];
      if (realModel && realModel.schema && realModel.schema.methods) {
        for (let methodName in realModel.schema.methods) {
          if (typeof realModel.schema.methods[methodName] === 'function' && !this[methodName]) {
            this[methodName] = realModel.schema.methods[methodName].bind(this);
          }
        }
      }
    }

    isModified(path) {
      return true; // 简单兼容 Mongoose 的 isModified 方法
    }

    async save() {
      let list = dbData[this.__modelName] || [];
      let index = list.findIndex(item => String(item._id) === String(this._id));
      this.updatedAt = new Date().toISOString();
      let plainObj = this.toObject();
      if (index >= 0) {
        list[index] = plainObj;
      } else {
        list.push(plainObj);
      }
      dbData[this.__modelName] = list;
      saveDb();
      return this;
    }

    toObject() {
      let copy = {};
      for (let key in this) {
        if (!key.startsWith('__') && typeof this[key] !== 'function') {
          copy[key] = this[key];
        }
      }
      return copy;
    }

    toJSON() {
      return this.toObject();
    }

    populate(path) {
      return this;
    }

    markModified() {
      return this;
    }
  }

  class MockQuery {
    constructor(modelName, query, queryType = 'find', updateData = null, options = null) {
      this.__modelName = modelName;
      this.__query = query;
      this.__queryType = queryType;
      this.__updateData = updateData;
      this.__options = options || {};
      this.__populatePaths = [];
      this.__sortField = null;
      this.__limitVal = null;
      this.__skipVal = null;
      this.__selectFields = null;
      this.__isLean = false;
    }

    populate(path) {
      this.__populatePaths.push(path);
      return this;
    }

    sort(sortObj) {
      this.__sortField = sortObj;
      return this;
    }

    limit(val) {
      this.__limitVal = val;
      return this;
    }

    skip(val) {
      this.__skipVal = val;
      return this;
    }

    select(fields) {
      this.__selectFields = fields;
      return this;
    }

    lean() {
      this.__isLean = true;
      return this;
    }

    async exec() {
      let list = dbData[this.__modelName] || [];

      // Auto-initialize system settings
      if (this.__modelName === 'SystemSettings' && list.length === 0) {
        const defaultSettings = [
          { key: 'maintenance_mode', value: false, description: '维护模式开关' },
          { key: 'maintenance_message', value: '服务器正在维护中，请稍后再试。', description: '维护模式提示信息' },
          { key: 'maintenance_end_time', value: null, description: '预计维护结束时间' },
          { key: 'maintenance_exempt_admin', value: false, description: '管理员是否豁免维护模式' },
          { key: 'maintenance_trigger_type', value: 'manual', description: '触发类型（manual=手动，schedule=定时计划）' }
        ];
        list = defaultSettings.map(s => ({
          _id: 'mock_setting_' + s.key,
          ...s,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        }));
        dbData['SystemSettings'] = list;
        saveDb();
      }

      if (this.__queryType === 'find') {
        let filtered = list.filter(item => matchQuery(item, this.__query));
        
        if (this.__sortField) {
          let field = Object.keys(this.__sortField)[0];
          let order = this.__sortField[field];
          filtered.sort((a, b) => {
            let valA = a[field];
            let valB = b[field];
            if (valA < valB) return order === -1 || order === 'desc' ? 1 : -1;
            if (valA > valB) return order === -1 || order === 'desc' ? -1 : 1;
            return 0;
          });
        }

        if (this.__skipVal !== null) {
          filtered = filtered.slice(this.__skipVal);
        }

        if (this.__limitVal !== null) {
          filtered = filtered.slice(0, this.__limitVal);
        }

        if (this.__isLean) {
          return filtered;
        }
        return filtered.map(item => new MockDocument(this.__modelName, item));
      }

      if (this.__queryType === 'findOne' || this.__queryType === 'findById') {
        let found = list.find(item => matchQuery(item, this.__query));
        if (!found) return null;
        if (this.__isLean) {
          return found;
        }
        return new MockDocument(this.__modelName, found);
      }

      if (this.__queryType === 'findOneAndUpdate' || this.__queryType === 'findByIdAndUpdate') {
        let foundIndex = list.findIndex(item => matchQuery(item, this.__query));
        let found = foundIndex >= 0 ? list[foundIndex] : null;
        
        if (!found) {
          if (this.__options.upsert) {
            let newDoc = { _id: 'mock_' + Math.random().toString(36).substr(2, 9), ...this.__query };
            newDoc = applyUpdate(newDoc, this.__updateData);
            list.push(newDoc);
            dbData[this.__modelName] = list;
            saveDb();
            return this.__isLean ? newDoc : new MockDocument(this.__modelName, newDoc);
          }
          return null;
        }
        
        found = applyUpdate(found, this.__updateData);
        found.updatedAt = new Date().toISOString();
        list[foundIndex] = found;
        dbData[this.__modelName] = list;
        saveDb();
        return this.__isLean ? found : new MockDocument(this.__modelName, found);
      }

      if (this.__queryType === 'count' || this.__queryType === 'countDocuments') {
        let filtered = list.filter(item => matchQuery(item, this.__query));
        return filtered.length;
      }

      if (this.__queryType === 'deleteOne' || this.__queryType === 'findByIdAndDelete') {
        let foundIndex = list.findIndex(item => matchQuery(item, this.__query));
        if (foundIndex >= 0) {
          let deleted = list.splice(foundIndex, 1);
          dbData[this.__modelName] = list;
          saveDb();
          return { deletedCount: 1, ...deleted[0] };
        }
        return { deletedCount: 0 };
      }

      if (this.__queryType === 'deleteMany') {
        let initialLength = list.length;
        let remaining = list.filter(item => !matchQuery(item, this.__query));
        dbData[this.__modelName] = remaining;
        saveDb();
        return { deletedCount: initialLength - remaining.length };
      }

      if (this.__queryType === 'updateOne') {
        let foundIndex = list.findIndex(item => matchQuery(item, this.__query));
        if (foundIndex >= 0) {
          list[foundIndex] = applyUpdate(list[foundIndex], this.__updateData);
          list[foundIndex].updatedAt = new Date().toISOString();
          dbData[this.__modelName] = list;
          saveDb();
          return { modifiedCount: 1 };
        }
        return { modifiedCount: 0 };
      }

      if (this.__queryType === 'updateMany') {
        let modifiedCount = 0;
        list.forEach((item, index) => {
          if (matchQuery(item, this.__query)) {
            list[index] = applyUpdate(item, this.__updateData);
            list[index].updatedAt = new Date().toISOString();
            modifiedCount++;
          }
        });
        if (modifiedCount > 0) {
          dbData[this.__modelName] = list;
          saveDb();
        }
        return { modifiedCount };
      }

      return null;
    }

    then(onFulfilled, onRejected) {
      return this.exec().then(onFulfilled, onRejected);
    }

    catch(onRejected) {
      return this.exec().catch(onRejected);
    }
  }

  class MockModel {
    constructor(modelName, schema) {
      this.__modelName = modelName;
      this.__schema = schema;
    }

    find(query) {
      return new MockQuery(this.__modelName, query, 'find');
    }

    findOne(query) {
      return new MockQuery(this.__modelName, query, 'findOne');
    }

    findById(id) {
      let q = typeof id === 'object' ? id : { _id: String(id) };
      return new MockQuery(this.__modelName, q, 'findOne');
    }

    findOneAndUpdate(query, update, options) {
      return new MockQuery(this.__modelName, query, 'findOneAndUpdate', update, options);
    }

    findByIdAndUpdate(id, update, options) {
      let q = typeof id === 'object' ? id : { _id: String(id) };
      return new MockQuery(this.__modelName, q, 'findOneAndUpdate', update, options);
    }

    findByIdAndDelete(id) {
      let q = typeof id === 'object' ? id : { _id: String(id) };
      return new MockQuery(this.__modelName, q, 'deleteOne');
    }

    findOneAndDelete(query) {
      return new MockQuery(this.__modelName, query, 'deleteOne');
    }

    deleteOne(query) {
      return new MockQuery(this.__modelName, query, 'deleteOne');
    }

    deleteMany(query) {
      return new MockQuery(this.__modelName, query, 'deleteMany');
    }

    updateOne(query, update, options) {
      return new MockQuery(this.__modelName, query, 'updateOne', update, options);
    }

    updateMany(query, update, options) {
      return new MockQuery(this.__modelName, query, 'updateMany', update, options);
    }

    countDocuments(query) {
      return new MockQuery(this.__modelName, query, 'countDocuments');
    }

    exists(query) {
      let q = typeof query === 'object' ? query : { _id: String(query) };
      let found = (dbData[this.__modelName] || []).find(item => matchQuery(item, q));
      return found ? { _id: found._id } : null;
    }

    distinct(field, query) {
      let list = dbData[this.__modelName] || [];
      if (query) list = list.filter(item => matchQuery(item, query));
      let values = list.map(item => item[field]).filter(v => v !== undefined);
      return Array.from(new Set(values));
    }

    count(query) {
      return this.countDocuments(query);
    }

    where(field, val) {
      let q = field ? (typeof field === 'object' ? field : { [field]: val }) : {};
      return new MockQuery(this.__modelName, q, 'find');
    }

    async create(data) {
      let docs = Array.isArray(data) ? data : [data];
      let results = [];
      for (let item of docs) {
        let doc = new MockDocument(this.__modelName, item);
        await doc.save();
        results.push(doc);
      }
      return Array.isArray(data) ? results : results[0];
    }

    async insertMany(arr) {
      return this.create(arr);
    }

    aggregate(pipeline) {
      return new MockQuery(this.__modelName, {}, 'find').lean();
    }
  }

  // Patch mongoose.Model.prototype.save
  const originalSave = mongoose.Model.prototype.save;
  mongoose.Model.prototype.save = async function(...args) {
    if (mongoose.__useMockDb) {
      const modelName = this.constructor.modelName;
      const mockDoc = new MockDocument(modelName, this.toObject ? this.toObject() : this);
      const saved = await mockDoc.save();
      Object.assign(this, saved);
      return this;
    } else {
      try {
        return await originalSave.apply(this, args);
      } catch (err) {
        if (
          err.name === 'MongoServerSelectionError' ||
          err.name === 'MongoNetworkError' ||
          err.name === 'MongoTimeoutError' ||
          err.name === 'MongoServerError' ||
          (err.message && (err.message.includes('timed out') || err.message.includes('connect') || err.message.includes('selection') || err.message.includes('whitelist')))
        ) {
          console.warn(`⚠️ [MongoDB Fallback] 真实 MongoDB save 失败 (${err.message})，自动回退到 Mock DB！`);
          mongoose.__useMockDb = true;
          const modelName = this.constructor.modelName;
          const mockDoc = new MockDocument(modelName, this.toObject ? this.toObject() : this);
          const saved = await mockDoc.save();
          Object.assign(this, saved);
          return this;
        }
        throw err;
      }
    }
  };

  // Helper error matcher for MongoDB errors
  function isMongoError(err) {
    if (!err) return false;
    return (
      err.name === 'MongoServerSelectionError' ||
      err.name === 'MongoNetworkError' ||
      err.name === 'MongoTimeoutError' ||
      err.name === 'MongoServerError' ||
      (err.message && (
        err.message.includes('timed out') ||
        err.message.includes('connect') ||
        err.message.includes('selection') ||
        err.message.includes('whitelist') ||
        err.message.includes('buffering timed out')
      ))
    );
  }

  // Patch mongoose.model
  const originalModel = mongoose.model.bind(mongoose);
  mongoose.model = function(name, schema) {
    const realModel = originalModel(name, schema);
    
    const staticMethods = [
      'find', 'findOne', 'findById', 'findOneAndUpdate', 'findByIdAndUpdate',
      'findByIdAndDelete', 'findOneAndDelete', 'deleteOne', 'deleteMany',
      'updateOne', 'updateMany', 'countDocuments', 'create', 'insertMany',
      'aggregate', 'populate', 'exists', 'distinct', 'count', 'where'
    ];

    const mockModelInst = new MockModel(name, schema);

    for (let method of staticMethods) {
      const originalMethod = realModel[method];
      if (originalMethod) {
        realModel[method] = function(...args) {
          if (mongoose.__useMockDb) {
            return mockModelInst[method](...args);
          } else {
            try {
              const res = originalMethod.apply(realModel, args);
              if (res && typeof res.exec === 'function') {
                const origExec = res.exec.bind(res);
                res.exec = function(...eArgs) {
                  return origExec(...eArgs).catch((err) => {
                    if (isMongoError(err)) {
                      console.warn(`⚠️ [MongoDB Fallback] 真实 MongoDB 查询失败 (${err.message})，自动回退到 Mock DB！`);
                      mongoose.__useMockDb = true;
                      const mockQuery = mockModelInst[method](...args);
                      return typeof mockQuery.exec === 'function' ? mockQuery.exec() : mockQuery;
                    }
                    throw err;
                  });
                };
                res.then = function(onFulfilled, onRejected) {
                  return res.exec().then(onFulfilled, onRejected);
                };
                res.catch = function(onRejected) {
                  return res.exec().catch(onRejected);
                };
                return res;
              } else if (res && typeof res.catch === 'function') {
                return res.catch((err) => {
                  if (isMongoError(err)) {
                    console.warn(`⚠️ [MongoDB Fallback] 真实 MongoDB 查询失败 (${err.message})，自动回退到 Mock DB！`);
                    mongoose.__useMockDb = true;
                    return mockModelInst[method](...args);
                  }
                  throw err;
                });
              }
              return res;
            } catch (err) {
              if (isMongoError(err)) {
                console.warn(`⚠️ [MongoDB Fallback] 真实 MongoDB 查询失败 (${err.message})，自动回退到 Mock DB！`);
                mongoose.__useMockDb = true;
                return mockModelInst[method](...args);
              }
              throw err;
            }
          }
        };
      }
    }

    if (schema && schema.statics) {
      for (let sName in schema.statics) {
        const originalStatic = realModel[sName];
        if (originalStatic) {
          realModel[sName] = function(...args) {
            if (mongoose.__useMockDb) {
              return schema.statics[sName].apply(realModel, args);
            } else {
              try {
                const res = originalStatic.apply(realModel, args);
                if (res && typeof res.exec === 'function') {
                  const origExec = res.exec.bind(res);
                  res.exec = function(...eArgs) {
                    return origExec(...eArgs).catch((err) => {
                      if (isMongoError(err)) {
                        console.warn(`⚠️ [MongoDB Fallback] 真实 static 方法失败 (${err.message})，自动回退到 Mock DB！`);
                        mongoose.__useMockDb = true;
                        return schema.statics[sName].apply(realModel, args);
                      }
                      throw err;
                    });
                  };
                  res.then = function(onFulfilled, onRejected) {
                    return res.exec().then(onFulfilled, onRejected);
                  };
                  res.catch = function(onRejected) {
                    return res.exec().catch(onRejected);
                  };
                  return res;
                } else if (res && typeof res.catch === 'function') {
                  return res.catch((err) => {
                    if (isMongoError(err)) {
                      console.warn(`⚠️ [MongoDB Fallback] 真实 static 方法失败 (${err.message})，自动回退到 Mock DB！`);
                      mongoose.__useMockDb = true;
                      return schema.statics[sName].apply(realModel, args);
                    }
                    throw err;
                  });
                }
                return res;
              } catch (err) {
                if (isMongoError(err)) {
                  console.warn(`⚠️ [MongoDB Fallback] 真实 static 方法失败 (${err.message})，自动回退到 Mock DB！`);
                  mongoose.__useMockDb = true;
                  return schema.statics[sName].apply(realModel, args);
                }
                throw err;
              }
            }
          };
        }
      }
    }

    return realModel;
  };
};
