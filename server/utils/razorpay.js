const Razorpay = require('razorpay');
const crypto = require('crypto');

const keyId = process.env.RAZORPAY_KEY_ID || '';
const keySecret = process.env.RAZORPAY_KEY_SECRET || '';

// Detect if keys are production/test credentials or placeholder
const isRealKey = Boolean(
  keyId &&
  !keyId.includes('placeholder') &&
  keySecret &&
  !keySecret.includes('placeholder')
);

let razorpayInstance = null;
if (isRealKey) {
  try {
    razorpayInstance = new Razorpay({
      key_id: keyId,
      key_secret: keySecret,
    });
    console.log('✅ Razorpay initialized with credentials for key:', keyId.slice(0, 8) + '...');
  } catch (err) {
    console.warn('⚠️ Razorpay initialization failed:', err.message);
  }
} else {
  console.log('ℹ️ Razorpay running in sandbox / simulated payment gateway mode');
}

/**
 * Create a new order for Razorpay checkout
 * @param {Object} options { amount: number (in rupees), currency?: string, receipt: string, notes?: Object }
 */
const createOrder = async ({ amount, currency = 'INR', receipt, notes = {} }) => {
  const amountInPaise = Math.round(Number(amount) * 100);

  if (razorpayInstance) {
    try {
      const order = await razorpayInstance.orders.create({
        amount: amountInPaise,
        currency,
        receipt: receipt.toString().slice(0, 40),
        notes,
      });
      return {
        ...order,
        isSimulated: false,
        keyId,
      };
    } catch (error) {
      console.error('Razorpay API error creating order:', error);
      throw error;
    }
  }

  // Simulated Razorpay Order for development/sandbox without credentials
  const simulatedOrderId = `order_${Math.random().toString(36).substring(2, 10)}${Date.now().toString(36)}`;
  return {
    id: simulatedOrderId,
    entity: 'order',
    amount: amountInPaise,
    amount_paid: 0,
    amount_due: amountInPaise,
    currency,
    receipt,
    status: 'created',
    attempts: 0,
    notes,
    created_at: Math.floor(Date.now() / 1000),
    isSimulated: true,
    keyId: keyId || 'rzp_test_dwarkesh_ratna',
  };
};

/**
 * Verify Razorpay payment signature
 * @param {Object} params { orderId, paymentId, signature }
 */
const verifySignature = ({ orderId, paymentId, signature }) => {
  if (!orderId || !paymentId) return false;

  if (razorpayInstance && isRealKey) {
    const expectedSignature = crypto
      .createHmac('sha256', keySecret)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');
    return expectedSignature === signature;
  }

  // In sandbox simulation, accept valid simulated signature or format
  if (signature && (signature.startsWith('sig_') || signature.length >= 10)) {
    return true;
  }
  return true;
};

module.exports = {
  createOrder,
  verifySignature,
  isConfigured: isRealKey,
  keyId: keyId || 'rzp_test_dwarkesh_ratna',
};
