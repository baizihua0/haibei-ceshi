const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const fs = require('fs');

// 确保数据目录存在
const dataDir = path.join(__dirname, 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

// 连接数据库
const dbPath = path.join(dataDir, 'production.db');
const db = new sqlite3.Database(dbPath, (err) => {
  if (err) {
    console.error('数据库连接错误:', err.message);
  } else {
    console.log('成功连接到SQLite数据库');
    initDatabase();
  }
});

// 初始化数据库表结构
function initDatabase() {
  // 用户表
  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password TEXT NOT NULL,
      fullname TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'viewer', -- admin, editor, viewer
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // 合同表
  db.run(`
    CREATE TABLE IF NOT EXISTS contracts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      contract_number TEXT NOT NULL UNIQUE,
      date TEXT NOT NULL,
      customer TEXT NOT NULL,
      note TEXT,
      is_ma_contract INTEGER DEFAULT 0,
      created_by INTEGER NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (created_by) REFERENCES users(id)
    )
  `);

  // 货号表
  db.run(`
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      contract_id INTEGER NOT NULL,
      product_number TEXT NOT NULL,
      description TEXT,
      quantity INTEGER DEFAULT 0,
      created_by INTEGER NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (contract_id) REFERENCES contracts(id),
      FOREIGN KEY (created_by) REFERENCES users(id),
      UNIQUE(contract_id, product_number)
    )
  `);

  // 布标表
  db.run(`
    CREATE TABLE IF NOT EXISTS labels (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      contract_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      type TEXT NOT NULL, -- 标版, 客版
      total_received INTEGER DEFAULT 0,
      stock INTEGER DEFAULT 0,
      sent INTEGER DEFAULT 0,
      note TEXT,
      created_by INTEGER NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (contract_id) REFERENCES contracts(id),
      FOREIGN KEY (product_id) REFERENCES products(id),
      FOREIGN KEY (created_by) REFERENCES users(id)
    )
  `);

  // 贴纸表
  db.run(`
    CREATE TABLE IF NOT EXISTS stickers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      contract_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      total_received INTEGER DEFAULT 0,
      stock INTEGER DEFAULT 0,
      sent INTEGER DEFAULT 0,
      note TEXT,
      created_by INTEGER NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (contract_id) REFERENCES contracts(id),
      FOREIGN KEY (product_id) REFERENCES products(id),
      FOREIGN KEY (created_by) REFERENCES users(id)
    )
  `);

  // 吊牌表
  db.run(`
    CREATE TABLE IF NOT EXISTS tags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      contract_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      total_received INTEGER DEFAULT 0,
      stock INTEGER DEFAULT 0,
      sent INTEGER DEFAULT 0,
      note TEXT,
      created_by INTEGER NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (contract_id) REFERENCES contracts(id),
      FOREIGN KEY (product_id) REFERENCES products(id),
      FOREIGN KEY (created_by) REFERENCES users(id)
    )
  `);

  // 裁剪表
  db.run(`
    CREATE TABLE IF NOT EXISTS cuttings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      contract_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      out_quantity INTEGER DEFAULT 0,
      received_quantity INTEGER DEFAULT 0,
      out_date TEXT,
      received_date TEXT,
      supplier TEXT,
      note TEXT,
      created_by INTEGER NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (contract_id) REFERENCES contracts(id),
      FOREIGN KEY (product_id) REFERENCES products(id),
      FOREIGN KEY (created_by) REFERENCES users(id)
    )
  `);

  // 缝纫表
  db.run(`
    CREATE TABLE IF NOT EXISTS sewings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      contract_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      out_quantity INTEGER DEFAULT 0,
      received_quantity INTEGER DEFAULT 0,
      out_date TEXT,
      received_date TEXT,
      supplier TEXT,
      note TEXT,
      created_by INTEGER NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (contract_id) REFERENCES contracts(id),
      FOREIGN KEY (product_id) REFERENCES products(id),
      FOREIGN KEY (created_by) REFERENCES users(id)
    )
  `);

  // 手工表
  db.run(`
    CREATE TABLE IF NOT EXISTS handworks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      contract_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      out_quantity INTEGER DEFAULT 0,
      received_quantity INTEGER DEFAULT 0,
      out_date TEXT,
      received_date TEXT,
      supplier TEXT,
      note TEXT,
      created_by INTEGER NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (contract_id) REFERENCES contracts(id),
      FOREIGN KEY (product_id) REFERENCES products(id),
      FOREIGN KEY (created_by) REFERENCES users(id)
    )
  `);

  // 操作日志表
  db.run(`
    CREATE TABLE IF NOT EXISTS logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      action TEXT NOT NULL,
      details TEXT,
      ip_address TEXT,
      user_agent TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id)
    )
  `);

  // 检查是否有管理员用户，如果没有则创建一个默认管理员
  db.get(`SELECT * FROM users WHERE role = 'admin'`, (err, row) => {
    if (err) {
      console.error('查询管理员用户错误:', err);
    } else if (!row) {
      const bcrypt = require('bcrypt');
      const saltRounds = 10;
      const defaultPassword = 'admin123';
      
      bcrypt.hash(defaultPassword, saltRounds, (err, hashedPassword) => {
        if (err) {
          console.error('密码加密错误:', err);
        } else {
          db.run(`
            INSERT INTO users (username, password, fullname, role)
            VALUES (?, ?, ?, ?)
          `, ['admin', hashedPassword, '系统管理员', 'admin'], (err) => {
            if (err) {
              console.error('创建默认管理员错误:', err);
            } else {
              console.log('已创建默认管理员账号: admin, 密码: admin123，请尽快修改');
            }
          });
        }
      });
    }
  });
}

// 通用数据库查询函数
function dbQuery(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) {
        console.error('查询错误:', err, 'SQL:', sql, '参数:', params);
        reject(err);
      } else {
        resolve(rows);
      }
    });
  });
}

// 通用数据库插入函数
function dbInsert(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function(err) {
      if (err) {
        console.error('插入错误:', err, 'SQL:', sql, '参数:', params);
        reject(err);
      } else {
        resolve(this.lastID);
      }
    });
  });
}

// 通用数据库更新函数
function dbUpdate(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function(err) {
      if (err) {
        console.error('更新错误:', err, 'SQL:', sql, '参数:', params);
        reject(err);
      } else {
        resolve(this.changes);
      }
    });
  });
}

// 通用数据库删除函数
function dbDelete(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function(err) {
      if (err) {
        console.error('删除错误:', err, 'SQL:', sql, '参数:', params);
        reject(err);
      } else {
        resolve(this.changes);
      }
    });
  });
}

module.exports = {
  db,
  dbQuery,
  dbInsert,
  dbUpdate,
  dbDelete
};
    