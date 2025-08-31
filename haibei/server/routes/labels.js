const express = require('express');
const router = express.Router();
const { body, validationResult } = require('express-validator');
const { dbQuery, dbInsert, dbUpdate, dbDelete } = require('../db');
const { authenticateToken, checkEditor } = require('../auth');

// 获取布标列表
router.get('/', authenticateToken, async (req, res) => {
  try {
    const { 
      contract_id, 
      product_id, 
      type,
      limit, 
      offset = 0, 
      search = '' 
    } = req.query;
    
    let query = `
      SELECT l.*, 
             c.contract_number,
             p.product_number,
             u.fullname as created_by_name
      FROM labels l
      LEFT JOIN contracts c ON l.contract_id = c.id
      LEFT JOIN products p ON l.product_id = p.id
      LEFT JOIN users u ON l.created_by = u.id
      WHERE 1 = 1
    `;
    
    const params = [];
    
    // 按合同筛选
    if (contract_id) {
      query += ` AND l.contract_id = ?`;
      params.push(contract_id);
    }
    
    // 按货号筛选
    if (product_id) {
      query += ` AND l.product_id = ?`;
      params.push(product_id);
    }
    
    // 按类型筛选
    if (type) {
      query += ` AND l.type = ?`;
      params.push(type);
    }
    
    // 搜索
    if (search) {
      query += ` AND (c.contract_number LIKE ? OR p.product_number LIKE ?)`;
      params.push(`%${search}%`, `%${search}%`);
    }
    
    query += ` ORDER BY l.created_at DESC`;
    
    if (limit) {
      query += ` LIMIT ? OFFSET ?`;
      params.push(parseInt(limit), parseInt(offset));
    }
    
    const labels = await dbQuery(query, params);
    
    // 获取总数（用于分页）
    let countQuery = `
      SELECT COUNT(*) as total 
      FROM labels l
      LEFT JOIN contracts c ON l.contract_id = c.id
      LEFT JOIN products p ON l.product_id = p.id
      WHERE 1 = 1
    `;
    
    const countParams = [];
    
    if (contract_id) {
      countQuery += ` AND l.contract_id = ?`;
      countParams.push(contract_id);
    }
    
    if (product_id) {
      countQuery += ` AND l.product_id = ?`;
      countParams.push(product_id);
    }
    
    if (type) {
      countQuery += ` AND l.type = ?`;
      countParams.push(type);
    }
    
    if (search) {
      countQuery += ` AND (c.contract_number LIKE ? OR p.product_number LIKE ?)`;
      countParams.push(`%${search}%`, `%${search}%`);
    }
    
    const countResult = await dbQuery(countQuery, countParams);
    const total = countResult[0].total;
    
    res.json({
      success: true,
      data: labels,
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
      message: '获取布标列表失败',
      error: error.message
    });
  }
});

// 获取单个布标详情
router.get('/:id', authenticateToken, async (req, res) => {
  try {
    const labelId = req.params.id;
    
    const labels = await dbQuery(
      `SELECT l.*, 
              c.contract_number,
              p.product_number,
              u.fullname as created_by_name
       FROM labels l
       LEFT JOIN contracts c ON l.contract_id = c.id
       LEFT JOIN products p ON l.product_id = p.id
       LEFT JOIN users u ON l.created_by = u.id
       WHERE l.id = ?`,
      [labelId]
    );
    
    if (labels.length === 0) {
      return res.status(404).json({
        success: false,
        message: '布标记录不存在'
      });
    }
    
    res.json({
      success: true,
      data: labels[0]
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: '获取布标详情失败',
      error: error.message
    });
  }
});

// 创建布标记录
router.post('/', [
  body('contract_id').notEmpty().withMessage('合同ID不能为空'),
  body('product_id').notEmpty().withMessage('货号ID不能为空'),
  body('type').isIn(['标版', '客版']).withMessage('布标类型必须是标版或客版'),
  body('total_received').optional().isInt({ min: 0 }).withMessage('总收到数量必须是非负整数'),
  body('stock').optional().isInt({ min: 0 }).withMessage('库存数量必须是非负整数'),
  body('sent').optional().isInt({ min: 0 }).withMessage('已发数量必须是非负整数')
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
    
    const { 
      contract_id, 
      product_id, 
      type, 
      total_received = 0, 
      stock = 0, 
      sent = 0, 
      note 
    } = req.body;
    
    // 检查合同是否存在
    const contracts = await dbQuery(
      `SELECT id FROM contracts WHERE id = ?`,
      [contract_id]
    );
    
    if (contracts.length === 0) {
      return res.status(404).json({
        success: false,
        message: '合同不存在'
      });
    }
    
    // 检查货号是否存在且属于该合同
    const products = await dbQuery(
      `SELECT id FROM products WHERE id = ? AND contract_id = ?`,
      [product_id, contract_id]
    );
    
    if (products.length === 0) {
      return res.status(404).json({
        success: false,
        message: '货号不存在或不属于该合同'
      });
    }
    
    // 创建布标记录
    const labelId = await dbInsert(
      `INSERT INTO labels 
       (contract_id, product_id, type, total_received, stock, sent, note, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [contract_id, product_id, type, total_received, stock, sent, note || '', req.user.id]
    );
    
    // 获取合同号和货号用于日志
    const contractInfo = await dbQuery(
      `SELECT c.contract_number, p.product_number 
       FROM contracts c
       LEFT JOIN products p ON c.id = p.contract_id
       WHERE c.id = ? AND p.id = ?`,
      [contract_id, product_id]
    );
    
    // 记录日志
    await dbInsert(
      `INSERT INTO logs (user_id, action, details) VALUES (?, ?, ?)`,
      [
        req.user.id, 
        '创建布标记录', 
        `为合同 ${contractInfo[0].contract_number} 货号 ${contractInfo[0].product_number} 创建了${type}布标记录`
      ]
    );
    
    res.status(201).json({
      success: true,
      message: '布标记录创建成功',
      data: { id: labelId, type, total_received, stock, sent }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: '创建布标记录失败',
      error: error.message
    });
  }
});

// 更新布标记录
router.put('/:id', [
  body('type').isIn(['标版', '客版']).withMessage('布标类型必须是标版或客版'),
  body('total_received').optional().isInt({ min: 0 }).withMessage('总收到数量必须是非负整数'),
  body('stock').optional().isInt({ min: 0 }).withMessage('库存数量必须是非负整数'),
  body('sent').optional().isInt({ min: 0 }).withMessage('已发数量必须是非负整数')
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
    
    const labelId = req.params.id;
    const { 
      type, 
      total_received, 
      stock, 
      sent, 
      note 
    } = req.body;
    
    // 检查布标记录是否存在
    const existingLabels = await dbQuery(
      `SELECT l.*, c.contract_number, p.product_number
       FROM labels l
       LEFT JOIN contracts c ON l.contract_id = c.id
       LEFT JOIN products p ON l.product_id = p.id
       WHERE l.id = ?`,
      [labelId]
    );
    
    if (existingLabels.length === 0) {
      return res.status(404).json({
        success: false,
        message: '布标记录不存在'
      });
    }
    
    const label = existingLabels[0];
    
    // 更新布标记录
    const updateData = [];
    const updateFields = [];
    
    if (type !== undefined) {
      updateFields.push('type = ?');
      updateData.push(type);
    }
    
    if (total_received !== undefined) {
      updateFields.push('total_received = ?');
      updateData.push(total_received);
    }
    
    if (stock !== undefined) {
      updateFields.push('stock = ?');
      updateData.push(stock);
    }
    
    if (sent !== undefined) {
      updateFields.push('sent = ?');
      updateData.push(sent);
    }
    
    if (note !== undefined) {
      updateFields.push('note = ?');
      updateData.push(note);
    }
    
    updateFields.push('updated_at = CURRENT_TIMESTAMP');
    updateData.push(labelId);
    
    await dbUpdate(
      `UPDATE labels SET ${updateFields.join(', ')} WHERE id = ?`,
      updateData
    );
    
    // 记录日志
    await dbInsert(
      `INSERT INTO logs (user_id, action, details) VALUES (?, ?, ?)`,
      [
        req.user.id, 
        '更新布标记录', 
        `更新了合同 ${label.contract_number} 货号 ${label.product_number} 的${label.type}布标记录`
      ]
    );
    
    res.json({
      success: true,
      message: '布标记录更新成功'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: '更新布标记录失败',
      error: error.message
    });
  }
});

// 删除布标记录
router.delete('/:id', authenticateToken, checkEditor, async (req, res) => {
  try {
    const labelId = req.params.id;
    
    // 检查布标记录是否存在
    const labels = await dbQuery(
      `SELECT l.*, c.contract_number, p.product_number
       FROM labels l
       LEFT JOIN contracts c ON l.contract_id = c.id
       LEFT JOIN products p ON l.product_id = p.id
       WHERE l.id = ?`,
      [labelId]
    );
    
    if (labels.length === 0) {
      return res.status(404).json({
        success: false,
        message: '布标记录不存在'
      });
    }
    
    const { contract_number, product_number, type } = labels[0];
    
    // 删除布标记录
    await dbDelete(
      `DELETE FROM labels WHERE id = ?`,
      [labelId]
    );
    
    // 记录日志
    await dbInsert(
      `INSERT INTO logs (user_id, action, details) VALUES (?, ?, ?)`,
      [
        req.user.id, 
        '删除布标记录', 
        `删除了合同 ${contract_number} 货号 ${product_number} 的${type}布标记录`
      ]
    );
    
    res.json({
      success: true,
      message: '布标记录删除成功'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: '删除布标记录失败',
      error: error.message
    });
  }
});

module.exports = router;
    