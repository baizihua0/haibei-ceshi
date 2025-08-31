const express = require('express');
const router = express.Router();
const { body, validationResult } = require('express-validator');
const { dbQuery, dbInsert, dbUpdate, dbDelete } = require('../db');
const { authenticateToken, checkEditor } = require('../auth');

// 获取所有合同
router.get('/', authenticateToken, async (req, res) => {
  try {
    const { limit, offset = 0, search = '' } = req.query;
    let query = `
      SELECT c.*, 
             u.fullname as created_by_name,
             COUNT(p.id) as productsCount,
             SUM(p.quantity) as totalQuantity
      FROM contracts c
      LEFT JOIN users u ON c.created_by = u.id
      LEFT JOIN products p ON c.id = p.contract_id
    `;
    
    const params = [];
    
    if (search) {
      query += ` WHERE c.contract_number LIKE ? OR c.customer LIKE ?`;
      params.push(`%${search}%`, `%${search}%`);
    }
    
    query += ` GROUP BY c.id ORDER BY c.date DESC`;
    
    if (limit) {
      query += ` LIMIT ? OFFSET ?`;
      params.push(parseInt(limit), parseInt(offset));
    }
    
    const contracts = await dbQuery(query, params);
    
    // 获取总数（用于分页）
    let countQuery = `SELECT COUNT(*) as total FROM contracts`;
    if (search) {
      countQuery += ` WHERE contract_number LIKE ? OR customer LIKE ?`;
    }
    
    const countParams = search ? [`%${search}%`, `%${search}%`] : [];
    const countResult = await dbQuery(countQuery, countParams);
    const total = countResult[0].total;
    
    res.json({
      success: true,
      data: contracts,
      pagination: {
        total,
        limit: limit ? parseInt(limit) : null,
        offset: parseInt(offset),
        pages: limit ? Math.ceil(total / limit) : 1
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: '获取合同列表失败',
      error: error.message
    });
  }
});

// 获取单个合同详情
router.get('/:id', authenticateToken, async (req, res) => {
  try {
    const contractId = req.params.id;
    
    // 获取合同基本信息
    const contracts = await dbQuery(
      `SELECT c.*, u.fullname as created_by_name
       FROM contracts c
       LEFT JOIN users u ON c.created_by = u.id
       WHERE c.id = ?`,
      [contractId]
    );
    
    if (contracts.length === 0) {
      return res.status(404).json({
        success: false,
        message: '合同不存在'
      });
    }
    
    const contract = contracts[0];
    
    // 获取合同下的产品
    const products = await dbQuery(
      `SELECT * FROM products WHERE contract_id = ?`,
      [contractId]
    );
    
    res.json({
      success: true,
      data: {
        ...contract,
        products
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: '获取合同详情失败',
      error: error.message
    });
  }
});

// 创建新合同
router.post('/', [
  body('contract_number').notEmpty().withMessage('合同号不能为空'),
  body('date').notEmpty().withMessage('合同日期不能为空'),
  body('customer').notEmpty().withMessage('客户名称不能为空')
], authenticateToken, checkEditor, async (req, res) => {
  try {
    // 验证请求数据
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        errors: errors.array()
      });
    }
    
    const { contract_number, date, customer, note, is_ma_contract = false } = req.body;
    
    // 检查合同号是否已存在
    const existingContracts = await dbQuery(
      `SELECT id FROM contracts WHERE contract_number = ?`,
      [contract_number]
    );
    
    if (existingContracts.length > 0) {
      return res.status(400).json({
        success: false,
        message: '合同号已存在'
      });
    }
    
    // 创建合同
    const contractId = await dbInsert(
      `INSERT INTO contracts 
       (contract_number, date, customer, note, is_ma_contract, created_by)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [contract_number, date, customer, note || '', is_ma_contract ? 1 : 0, req.user.id]
    );
    
    // 记录日志
    await dbInsert(
      `INSERT INTO logs (user_id, action, details) VALUES (?, ?, ?)`,
      [req.user.id, '创建合同', `创建了合同 ${contract_number}`]
    );
    
    res.status(201).json({
      success: true,
      message: '合同创建成功',
      data: { id: contractId, contract_number, date, customer }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: '创建合同失败',
      error: error.message
    });
  }
});

// 更新合同
router.put('/:id', [
  body('contract_number').notEmpty().withMessage('合同号不能为空'),
  body('date').notEmpty().withMessage('合同日期不能为空'),
  body('customer').notEmpty().withMessage('客户名称不能为空')
], authenticateToken, checkEditor, async (req, res) => {
  try {
    // 验证请求数据
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        errors: errors.array()
      });
    }
    
    const contractId = req.params.id;
    const { contract_number, date, customer, note, is_ma_contract = false } = req.body;
    
    // 检查合同是否存在
    const existingContracts = await dbQuery(
      `SELECT id FROM contracts WHERE id = ?`,
      [contractId]
    );
    
    if (existingContracts.length === 0) {
      return res.status(404).json({
        success: false,
        message: '合同不存在'
      });
    }
    
    // 检查合同号是否已被其他合同使用
    const duplicateContracts = await dbQuery(
      `SELECT id FROM contracts WHERE contract_number = ? AND id != ?`,
      [contract_number, contractId]
    );
    
    if (duplicateContracts.length > 0) {
      return res.status(400).json({
        success: false,
        message: '合同号已被使用'
      });
    }
    
    // 更新合同
    await dbUpdate(
      `UPDATE contracts 
       SET contract_number = ?, date = ?, customer = ?, note = ?, is_ma_contract = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [contract_number, date, customer, note || '', is_ma_contract ? 1 : 0, contractId]
    );
    
    // 记录日志
    await dbInsert(
      `INSERT INTO logs (user_id, action, details) VALUES (?, ?, ?)`,
      [req.user.id, '更新合同', `更新了合同 ${contract_number}`]
    );
    
    res.json({
      success: true,
      message: '合同更新成功'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: '更新合同失败',
      error: error.message
    });
  }
});

// 删除合同
router.delete('/:id', authenticateToken, checkEditor, async (req, res) => {
  try {
    const contractId = req.params.id;
    
    // 检查合同是否存在
    const contracts = await dbQuery(
      `SELECT contract_number FROM contracts WHERE id = ?`,
      [contractId]
    );
    
    if (contracts.length === 0) {
      return res.status(404).json({
        success: false,
        message: '合同不存在'
      });
    }
    
    const contractNumber = contracts[0].contract_number;
    
    // 检查是否有相关产品
    const products = await dbQuery(
      `SELECT id FROM products WHERE contract_id = ?`,
      [contractId]
    );
    
    if (products.length > 0) {
      return res.status(400).json({
        success: false,
        message: '该合同下存在产品，无法删除。请先删除相关产品。'
      });
    }
    
    // 删除合同
    await dbDelete(
      `DELETE FROM contracts WHERE id = ?`,
      [contractId]
    );
    
    // 记录日志
    await dbInsert(
      `INSERT INTO logs (user_id, action, details) VALUES (?, ?, ?)`,
      [req.user.id, '删除合同', `删除了合同 ${contractNumber}`]
    );
    
    res.json({
      success: true,
      message: '合同删除成功'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: '删除合同失败',
      error: error.message
    });
  }
});

// 添加货号到合同
router.post('/:contractId/products', [
  body('product_number').notEmpty().withMessage('货号不能为空'),
  body('quantity').optional().isInt({ min: 0 }).withMessage('数量必须是非负整数')
], authenticateToken, checkEditor, async (req, res) => {
  try {
    // 验证请求数据
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        errors: errors.array()
      });
    }
    
    const contractId = req.params.contractId;
    const { product_number, description, quantity = 0 } = req.body;
    
    // 检查合同是否存在
    const contracts = await dbQuery(
      `SELECT contract_number FROM contracts WHERE id = ?`,
      [contractId]
    );
    
    if (contracts.length === 0) {
      return res.status(404).json({
        success: false,
        message: '合同不存在'
      });
    }
    
    const contractNumber = contracts[0].contract_number;
    
    // 检查货号是否已存在于该合同
    const existingProducts = await dbQuery(
      `SELECT id FROM products WHERE contract_id = ? AND product_number = ?`,
      [contractId, product_number]
    );
    
    if (existingProducts.length > 0) {
      return res.status(400).json({
        success: false,
        message: '该合同下已存在此货号'
      });
    }
    
    // 添加货号
    const productId = await dbInsert(
      `INSERT INTO products 
       (contract_id, product_number, description, quantity, created_by)
       VALUES (?, ?, ?, ?, ?)`,
      [contractId, product_number, description || '', quantity, req.user.id]
    );
    
    // 记录日志
    await dbInsert(
      `INSERT INTO logs (user_id, action, details) VALUES (?, ?, ?)`,
      [req.user.id, '添加货号', `为合同 ${contractNumber} 添加了货号 ${product_number}`]
    );
    
    res.status(201).json({
      success: true,
      message: '货号添加成功',
      data: { id: productId, product_number, quantity }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: '添加货号失败',
      error: error.message
    });
  }
});

// 更新货号信息
router.put('/products/:id', [
  body('product_number').notEmpty().withMessage('货号不能为空'),
  body('quantity').optional().isInt({ min: 0 }).withMessage('数量必须是非负整数')
], authenticateToken, checkEditor, async (req, res) => {
  try {
    // 验证请求数据
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        errors: errors.array()
      });
    }
    
    const productId = req.params.id;
    const { product_number, description, quantity = 0 } = req.body;
    
    // 检查货号是否存在
    const existingProducts = await dbQuery(
      `SELECT p.*, c.contract_number 
       FROM products p
       LEFT JOIN contracts c ON p.contract_id = c.id
       WHERE p.id = ?`,
      [productId]
    );
    
    if (existingProducts.length === 0) {
      return res.status(404).json({
        success: false,
        message: '货号不存在'
      });
    }
    
    const product = existingProducts[0];
    const contractNumber = product.contract_number;
    
    // 检查货号是否已被同合同下的其他记录使用
    if (product_number !== product.product_number) {
      const duplicateProducts = await dbQuery(
        `SELECT id FROM products WHERE contract_id = ? AND product_number = ? AND id != ?`,
        [product.contract_id, product_number, productId]
      );
      
      if (duplicateProducts.length > 0) {
        return res.status(400).json({
          success: false,
          message: '该合同下已存在此货号'
        });
      }
    }
    
    // 更新货号
    await dbUpdate(
      `UPDATE products 
       SET product_number = ?, description = ?, quantity = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [product_number, description || '', quantity, productId]
    );
    
    // 记录日志
    await dbInsert(
      `INSERT INTO logs (user_id, action, details) VALUES (?, ?, ?)`,
      [req.user.id, '更新货号', `更新了合同 ${contractNumber} 的货号 ${product_number}`]
    );
    
    res.json({
      success: true,
      message: '货号更新成功'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: '更新货号失败',
      error: error.message
    });
  }
});

// 删除货号
router.delete('/products/:id', authenticateToken, checkEditor, async (req, res) => {
  try {
    const productId = req.params.id;
    
    // 检查货号是否存在
    const products = await dbQuery(
      `SELECT p.product_number, c.contract_number 
       FROM products p
       LEFT JOIN contracts c ON p.contract_id = c.id
       WHERE p.id = ?`,
      [productId]
    );
    
    if (products.length === 0) {
      return res.status(404).json({
        success: false,
        message: '货号不存在'
      });
    }
    
    const { product_number, contract_number } = products[0];
    
    // 检查是否有相关的布标、贴纸等记录
    const relatedLabels = await dbQuery(`SELECT id FROM labels WHERE product_id = ?`, [productId]);
    const relatedStickers = await dbQuery(`SELECT id FROM stickers WHERE product_id = ?`, [productId]);
    const relatedTags = await dbQuery(`SELECT id FROM tags WHERE product_id = ?`, [productId]);
    const relatedCuttings = await dbQuery(`SELECT id FROM cuttings WHERE product_id = ?`, [productId]);
    const relatedSewings = await dbQuery(`SELECT id FROM sewings WHERE product_id = ?`, [productId]);
    const relatedHandworks = await dbQuery(`SELECT id FROM handworks WHERE product_id = ?`, [productId]);
    
    if (relatedLabels.length > 0 || relatedStickers.length > 0 || relatedTags.length > 0 ||
        relatedCuttings.length > 0 || relatedSewings.length > 0 || relatedHandworks.length > 0) {
      return res.status(400).json({
        success: false,
        message: '该货号下存在相关记录，无法删除。请先删除相关记录。'
      });
    }
    
    // 删除货号
    await dbDelete(
      `DELETE FROM products WHERE id = ?`,
      [productId]
    );
    
    // 记录日志
    await dbInsert(
      `INSERT INTO logs (user_id, action, details) VALUES (?, ?, ?)`,
      [req.user.id, '删除货号', `删除了合同 ${contract_number} 的货号 ${product_number}`]
    );
    
    res.json({
      success: true,
      message: '货号删除成功'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: '删除货号失败',
      error: error.message
    });
  }
});

module.exports = router;
    