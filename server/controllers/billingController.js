const Bill = require('../models/Bill');
const User = require('../models/User');
const Property = require('../models/Property');
const Notification = require('../models/Notification');
const { generateMonthlyBills, markOverdueBills, generateReceiptNumber } = require('../utils/billingCalculator');
const jioonepay = require('../utils/jioonepay');
const { validateUPI, validateCard, validateBank } = require('../utils/paymentValidator');

// @desc    Generate bills (Admin trigger or Cron)
// @route   POST /api/billing/generate
exports.generateBills = async (req, res) => {
  try {
    const options = req.body || {};
    const count = await generateMonthlyBills(options);

    // Notify connected clients
    const io = req.app.get('io');
    if (io) {
      io.emit('new_notice', {
        title: 'New Maintenance Bills Generated',
        message: `${options.title || 'Maintenance'} bills for ${options.month || 'the selected period'} have been published.`,
      });
    }

    res.json({
      message: `Successfully generated ${count} bill(s) for ${options.month || 'selected period'}. New and existing residents can now view and pay their bills.`,
      count,
    });
  } catch (error) {
    console.error('Error in generateBills:', error);
    res.status(500).json({ message: error.message });
  }
};

// @desc    Get all bills (Admin)
// @route   GET /api/billing
exports.getAllBills = async (req, res) => {
  try {
    const { month, status } = req.query;
    let filter = {};
    if (month) filter.month = month;
    if (status) filter.status = status;

    const bills = await Bill.find(filter)
      .populate('propertyId', 'block flatNumber type')
      .populate('residentId', 'name email phone')
      .sort({ createdAt: -1 });

    res.json(bills);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Get my bills (Resident - works for both new and existing users)
// @route   GET /api/billing/my-bills
exports.getMyBills = async (req, res) => {
  try {
    const user = await User.findById(req.user._id).populate('propertyId');

    // 1. If resident doesn't have a flat yet, automatically assign an available flat
    if (!user.propertyId) {
      let prop = await Property.findOne({ ownerId: user._id })
        || await Property.findOne({ status: 'vacant', ownerId: null })
        || await Property.findOne({ ownerId: null })
        || await Property.findOne();

      if (prop) {
        user.propertyId = prop._id;
        if (!prop.ownerId) {
          prop.ownerId = user._id;
          prop.status = 'occupied';
          await prop.save();
        }
        await user.save();
      }
    }

    // 2. Link any flat bills to this resident
    if (user.propertyId) {
      const propId = user.propertyId._id || user.propertyId;
      await Bill.updateMany(
        { propertyId: propId, residentId: { $ne: user._id } },
        { residentId: user._id }
      );
    }

    // 3. Query all bills matching residentId or propertyId
    const filter = {
      $or: [
        { residentId: user._id },
      ],
    };
    if (user.propertyId) {
      filter.$or.push({ propertyId: user.propertyId._id || user.propertyId });
    }

    let bills = await Bill.find(filter)
      .populate('propertyId', 'block flatNumber type')
      .sort({ createdAt: -1 });

    // 4. If this resident user has ZERO bills, auto-generate their initial maintenance bill so it reflects immediately!
    if (bills.length === 0) {
      const now = new Date();
      const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      const invSuffix = Date.now().toString(36).slice(-4).toUpperCase();
      const invoiceNumber = `INV-${month.replace('-', '')}-RES-${invSuffix}`;

      const newBill = await Bill.create({
        title: 'Monthly Maintenance',
        billType: 'maintenance',
        invoiceNumber,
        propertyId: user.propertyId?._id || user.propertyId || null,
        residentId: user._id,
        amount: 4000,
        month,
        dueDate: new Date(now.getFullYear(), now.getMonth(), 25),
        breakdown: {
          maintenance: 3000,
          water: 200,
          parking: 500,
          sinkingFund: 300,
          other: 0,
        },
      });

      bills = [await Bill.findById(newBill._id).populate('propertyId', 'block flatNumber type')];
    }

    res.json(bills);
  } catch (error) {
    console.error('Error in getMyBills:', error);
    res.status(500).json({ message: error.message });
  }
};

// @desc    Pay bill (mock payment)
// @route   POST /api/billing/:id/pay
exports.payBill = async (req, res) => {
  try {
    const { paymentMethod } = req.body;
    const bill = await Bill.findById(req.params.id);

    if (!bill) {
      return res.status(404).json({ message: 'Bill not found' });
    }

    if (bill.status === 'paid') {
      return res.status(400).json({ message: 'Bill already paid' });
    }

    // Mock payment processing
    bill.status = 'paid';
    bill.paymentId = `PAY_${Date.now()}`;
    bill.paymentMethod = paymentMethod || 'upi';
    bill.paidAt = new Date();
    bill.receiptNumber = generateReceiptNumber();
    await bill.save();

    // Create notification
    await Notification.create({
      userId: bill.residentId,
      title: 'Payment Successful',
      message: `Your maintenance bill of ₹${bill.amount} for ${bill.month} has been paid. Receipt: ${bill.receiptNumber}`,
      type: 'billing',
      referenceId: bill._id,
    });

    res.json({
      message: 'Payment successful',
      bill,
      receipt: {
        receiptNumber: bill.receiptNumber,
        amount: bill.amount,
        paymentMethod: bill.paymentMethod,
        paidAt: bill.paidAt,
      },
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Get billing stats (Admin)
// @route   GET /api/billing/stats
exports.getBillingStats = async (req, res) => {
  try {
    const { month } = req.query;
    const currentMonth = month || `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;

    const total = await Bill.countDocuments({ month: currentMonth });
    const paid = await Bill.countDocuments({ month: currentMonth, status: 'paid' });
    const pending = await Bill.countDocuments({ month: currentMonth, status: 'pending' });
    const overdue = await Bill.countDocuments({ month: currentMonth, status: 'overdue' });

    const totalAmount = await Bill.aggregate([
      { $match: { month: currentMonth } },
      { $group: { _id: null, total: { $sum: '$amount' } } },
    ]);

    const collectedAmount = await Bill.aggregate([
      { $match: { month: currentMonth, status: 'paid' } },
      { $group: { _id: null, total: { $sum: '$amount' } } },
    ]);

    res.json({
      month: currentMonth,
      total,
      paid,
      pending,
      overdue,
      totalAmount: totalAmount[0]?.total || 0,
      collectedAmount: collectedAmount[0]?.total || 0,
      collectionRate: total > 0 ? Math.round((paid / total) * 100) : 0,
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Send payment reminder
// @route   POST /api/billing/:id/remind
exports.sendReminder = async (req, res) => {
  try {
    const bill = await Bill.findById(req.params.id).populate('residentId', 'name');

    if (!bill || bill.status === 'paid') {
      return res.status(400).json({ message: 'Invalid bill or already paid' });
    }

    bill.remindersSent += 1;
    await bill.save();

    await Notification.create({
      userId: bill.residentId._id,
      title: 'Payment Reminder',
      message: `Your maintenance bill of ₹${bill.amount} for ${bill.month} is pending. Please pay at the earliest.`,
      type: 'billing',
      referenceId: bill._id,
    });

    const io = req.app.get('io');
    if (io) {
      io.to(`user_${bill.residentId._id}`).emit('payment_reminder', {
        bill,
        message: `Payment reminder for ₹${bill.amount}`,
      });
    }

    res.json({ message: 'Reminder sent successfully' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Mark overdue bills
// @route   POST /api/billing/mark-overdue
exports.markOverdue = async (req, res) => {
  try {
    const count = await markOverdueBills();
    res.json({ message: `Marked ${count} bills as overdue` });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Get JioOnePay payment configuration
// @route   GET /api/billing/payment-config
exports.getPaymentConfig = async (req, res) => {
  try {
    res.json({
      gateway: 'jioonepay',
      merchantId: jioonepay.merchantId,
      isConfigured: jioonepay.isConfigured,
      currency: 'INR',
      societyName: 'Dwarkesh Ratna Co-op Housing Society',
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Initiate JioOnePay sale for bill payment
// @route   POST /api/billing/:id/create-jioonepay-order
exports.createJioOnePayOrder = async (req, res) => {
  try {
    const bill = await Bill.findById(req.params.id)
      .populate('propertyId', 'block flatNumber')
      .populate('residentId', 'name email phone');

    if (!bill) {
      return res.status(404).json({ message: 'Bill not found' });
    }

    if (bill.status === 'paid') {
      return res.status(400).json({ message: 'This bill has already been paid.' });
    }

    const receipt = bill.invoiceNumber || bill.receiptNumber || `INV_${bill._id.toString().slice(-8).toUpperCase()}`;
    const merchantTxnNo = jioonepay.generateMerchantTxnNo('DR');

    const sale = await jioonepay.initiateSale({
      amount: bill.amount,
      merchantTxnNo,
      customerEmailID: bill.residentId?.email || req.user.email || '',
      customerMobileNo: bill.residentId?.phone || req.user.phone || '',
      addlParam1: bill._id.toString(),
      addlParam2: bill.month,
    });

    // Save merchantTxnNo and tranCtx for callback / status check matching
    bill.merchantTxnNo = sale.merchantTxnNo;
    bill.tranCtx = sale.tranCtx || '';
    bill.paymentGateway = 'jioonepay';
    await bill.save();

    res.json({
      merchantTxnNo: sale.merchantTxnNo,
      tranCtx: sale.tranCtx,
      redirectURI: sale.redirectURI,
      checkoutUrl: sale.checkoutUrl,
      amount: sale.amountInPaise,
      formattedAmount: sale.amount,
      currency: sale.currency,
      merchantId: sale.merchantId,
      isSimulated: sale.isSimulated,
      bill: {
        id: bill._id,
        amount: bill.amount,
        month: bill.month,
        invoiceNumber: receipt,
        flat: bill.propertyId ? `${bill.propertyId.block}-${bill.propertyId.flatNumber}` : '',
        residentName: bill.residentId?.name || req.user.name,
        breakdown: bill.breakdown,
      },
    });
  } catch (error) {
    console.error('Failed to initiate JioOnePay sale:', error);
    res.status(500).json({ message: error.message || 'Error initiating JioOnePay payment' });
  }
};

// Helper to mark a bill paid and notify the resident
const markBillAsPaid = async ({ bill, req, paymentId, paymentMethod, upiVpa, cardDetails, bankName, merchantTxnNo }) => {
  if (paymentMethod && paymentMethod.includes('upi')) {
    const vpaToCheck = upiVpa || 'resident@okhdfcbank';
    const upiValidation = validateUPI(vpaToCheck);
    if (upiVpa && !upiValidation.isValid) {
      const err = new Error(upiValidation.message);
      err.statusCode = 400;
      throw err;
    }
    bill.upiVpa = upiValidation.vpa || vpaToCheck;
    bill.bankName = upiValidation.bank || 'NPCI Linked Bank';
    bill.bankReference = `UPI_RR_${Date.now().toString().slice(-8)}`;
  } else if (paymentMethod && paymentMethod.includes('card')) {
    if (cardDetails) {
      const cardValidation = validateCard(cardDetails);
      if (!cardValidation.isValid) {
        const err = new Error(cardValidation.message);
        err.statusCode = 400;
        throw err;
      }
      bill.cardNetwork = cardValidation.network;
      bill.cardLast4 = cardValidation.last4;
      bill.bankName = `${cardValidation.network} Card Gateway`;
    }
  } else if (paymentMethod && paymentMethod.includes('netbanking')) {
    const bankToCheck = bankName || 'HDFC Bank';
    const bankValidation = validateBank(bankToCheck);
    bill.bankName = bankValidation.bankName || bankToCheck;
    bill.bankReference = `${bankValidation.code || 'BANK'}_TXN_${Date.now().toString().slice(-6)}`;
  }

  bill.status = 'paid';
  bill.paymentGateway = 'jioonepay';
  bill.paymentId = paymentId || `JOP_${Date.now()}`;
  bill.merchantTxnNo = merchantTxnNo || bill.merchantTxnNo;
  bill.paymentMethod = paymentMethod || 'jioonepay';
  bill.paidAt = new Date();
  bill.receiptNumber = bill.receiptNumber || generateReceiptNumber();
  await bill.save();

  const targetUserId = bill.residentId?._id || bill.residentId || req.user?._id;
  if (targetUserId) {
    await Notification.create({
      userId: targetUserId,
      title: 'Payment Successful',
      message: `Your maintenance payment of ₹${bill.amount.toLocaleString()} for ${bill.month} is confirmed via JioOnePay. Receipt: ${bill.receiptNumber}`,
      type: 'billing',
      referenceId: bill._id,
    });

    const io = req.app.get('io');
    if (io) {
      io.to(`user_${targetUserId}`).emit('payment_success', {
        billId: bill._id,
        receiptNumber: bill.receiptNumber,
        amount: bill.amount,
        paymentId: bill.paymentId,
        gateway: 'jioonepay',
      });
    }
  }

  return bill;
};

// @desc    Verify JioOnePay payment and mark bill as paid (sandbox / client verification)
// @route   POST /api/billing/:id/verify-payment
exports.verifyJioOnePayPayment = async (req, res) => {
  try {
    const {
      merchantTxnNo,
      txnID,
      paymentID,
      secureHash,
      responseCode,
      paymentMethod,
      upiVpa,
      cardDetails,
      bankName,
    } = req.body;

    const bill = await Bill.findById(req.params.id)
      .populate('propertyId', 'block flatNumber')
      .populate('residentId', 'name email phone');

    if (!bill) {
      return res.status(404).json({ message: 'Bill not found' });
    }

    if (bill.status === 'paid') {
      return res.status(400).json({ message: 'This bill has already been paid.' });
    }

    const verification = jioonepay.verifyPaymentResponse({
      ...req.body,
      merchantTxnNo: merchantTxnNo || bill.merchantTxnNo,
      txnID,
      paymentID,
      secureHash,
      responseCode,
    });

    if (!verification.isValid) {
      return res.status(400).json({ message: verification.message || 'Invalid payment signature. Verification failed.' });
    }

    await markBillAsPaid({
      bill,
      req,
      paymentId: txnID || paymentID || `JOP_${Date.now()}`,
      merchantTxnNo: merchantTxnNo || bill.merchantTxnNo,
      paymentMethod: paymentMethod || 'jioonepay',
      upiVpa,
      cardDetails,
      bankName,
    });

    res.json({
      success: true,
      message: 'Payment verified via JioOnePay and bill marked as paid successfully.',
      bill,
      receipt: {
        receiptNumber: bill.receiptNumber,
        invoiceNumber: bill.invoiceNumber || bill.receiptNumber,
        amount: bill.amount,
        paymentId: bill.paymentId,
        merchantTxnNo: bill.merchantTxnNo,
        paymentGateway: 'jioonepay',
        paymentMethod: bill.paymentMethod,
        upiVpa: bill.upiVpa,
        bankName: bill.bankName,
        bankReference: bill.bankReference,
        cardNetwork: bill.cardNetwork,
        cardLast4: bill.cardLast4,
        paidAt: bill.paidAt,
        month: bill.month,
        breakdown: bill.breakdown,
        flat: bill.propertyId ? `${bill.propertyId.block}-${bill.propertyId.flatNumber}` : '',
        residentName: bill.residentId?.name || req.user.name,
      },
    });
  } catch (error) {
    console.error('Failed to verify JioOnePay payment:', error);
    res.status(error.statusCode || 500).json({ message: error.message || 'Error verifying JioOnePay payment' });
  }
};

// @desc    Handle JioOnePay returnURL callback (browser redirect / webhook POST or GET)
// @route   POST/GET /api/billing/jioonepay/callback
exports.handleJioOnePayCallback = async (req, res) => {
  const payload = Object.keys(req.body || {}).length > 0 ? req.body : req.query || {};
  const redirectBase = `${jioonepay.clientUrl}/resident/bills`;

  try {
    const merchantTxnNo = payload.merchantTxnNo;
    if (!merchantTxnNo) {
      return res.redirect(`${redirectBase}?payment=failed&reason=${encodeURIComponent('Missing transaction reference')}`);
    }

    const bill = await Bill.findOne({ merchantTxnNo })
      .populate('propertyId', 'block flatNumber')
      .populate('residentId', 'name email phone');

    if (!bill) {
      return res.redirect(`${redirectBase}?payment=failed&reason=${encodeURIComponent('Bill not found for transaction')}`);
    }

    if (bill.status === 'paid') {
      return res.redirect(`${redirectBase}?payment=success&receipt=${encodeURIComponent(bill.receiptNumber || '')}`);
    }

    const verification = jioonepay.verifyPaymentResponse(payload);
    if (!verification.isValid) {
      return res.redirect(
        `${redirectBase}?payment=failed&reason=${encodeURIComponent(verification.message || 'Payment verification failed')}`
      );
    }

    const modeMap = {
      UPI: 'jioonepay_upi',
      Card: 'jioonepay_card',
      NB: 'jioonepay_netbanking',
    };
    const resolvedMethod = modeMap[payload.paymentMode] || 'jioonepay';

    await markBillAsPaid({
      bill,
      req,
      paymentId: payload.txnID || payload.paymentID || merchantTxnNo,
      merchantTxnNo,
      paymentMethod: resolvedMethod,
      bankName: payload.acqName || payload.bankName || '',
    });

    return res.redirect(`${redirectBase}?payment=success&receipt=${encodeURIComponent(bill.receiptNumber)}`);
  } catch (error) {
    console.error('JioOnePay callback error:', error);
    return res.redirect(`${redirectBase}?payment=failed&reason=${encodeURIComponent(error.message || 'Callback error')}`);
  }
};

// @desc    Check JioOnePay transaction status via Command API
// @route   GET /api/billing/:id/jioonepay-status
exports.checkJioOnePayStatus = async (req, res) => {
  try {
    const bill = await Bill.findById(req.params.id);
    if (!bill) {
      return res.status(404).json({ message: 'Bill not found' });
    }
    if (!bill.merchantTxnNo) {
      return res.status(400).json({ message: 'No JioOnePay transaction initiated for this bill.' });
    }

    const status = await jioonepay.checkTransactionStatus({
      merchantTxnNo: bill.merchantTxnNo,
      originalTxnNo: bill.merchantTxnNo,
      amount: bill.amount,
    });

    res.json(status);
  } catch (error) {
    console.error('Failed to check JioOnePay status:', error);
    res.status(500).json({ message: error.message || 'Error checking JioOnePay status' });
  }
};

// @desc    Validate UPI Virtual Payment Address (VPA) with NPCI bank handles
// @route   POST /api/billing/validate-upi
exports.validateUPIVpa = async (req, res) => {
  try {
    const { vpa } = req.body;
    const result = validateUPI(vpa);
    if (!result.isValid) {
      return res.status(400).json(result);
    }
    res.json(result);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Validate Card Number (Luhn Checksum), Expiry, and CVV
// @route   POST /api/billing/validate-card
exports.validateCardDetails = async (req, res) => {
  try {
    const result = validateCard(req.body);
    if (!result.isValid) {
      return res.status(400).json(result);
    }
    res.json(result);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Create individual/custom bill
// @route   POST /api/billing/custom
exports.createCustomBill = async (req, res) => {
  try {
    const {
      title,
      billType,
      month,
      amount,
      dueDate,
      propertyId,
      residentId,
      breakdown,
    } = req.body;

    let targetResidentId = residentId;
    let targetPropertyId = propertyId;

    if (!targetResidentId && targetPropertyId) {
      const prop = await Property.findById(targetPropertyId);
      targetResidentId = prop?.ownerId;
    }

    if (!targetResidentId) {
      const firstRes = await User.findOne({ role: 'resident' });
      targetResidentId = firstRes?._id;
    }

    const now = new Date();
    const finalMonth = month || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const invSuffix = Date.now().toString(36).slice(-4).toUpperCase() + Math.random().toString(36).slice(-2).toUpperCase();
    const invoiceNumber = `INV-${finalMonth.replace('-', '')}-CUST-${invSuffix}`;

    const bill = await Bill.create({
      title: title || 'Special Maintenance Assessment',
      billType: billType || 'other',
      invoiceNumber,
      propertyId: targetPropertyId || null,
      residentId: targetResidentId,
      amount: Number(amount) || 2500,
      month: finalMonth,
      dueDate: dueDate ? new Date(dueDate) : new Date(now.getFullYear(), now.getMonth(), 25),
      breakdown: breakdown || {
        maintenance: Number(amount) || 2500,
        water: 0,
        parking: 0,
        sinkingFund: 0,
        other: 0,
      },
    });

    const populated = await Bill.findById(bill._id)
      .populate('propertyId', 'block flatNumber')
      .populate('residentId', 'name email');

    res.status(201).json({
      message: 'Custom bill created successfully and assigned to resident',
      bill: populated,
    });
  } catch (error) {
    console.error('Error creating custom bill:', error);
    res.status(500).json({ message: error.message });
  }
};


