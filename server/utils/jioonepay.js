const crypto = require('crypto');

const merchantId = process.env.JIOONEPAY_MERCHANT_ID || '';
const secretKey = process.env.JIOONEPAY_SECRET_KEY || '';
const aggregatorId = process.env.JIOONEPAY_AGGREGATOR_ID || '';
const baseUrl = (process.env.JIOONEPAY_BASE_URL || 'https://uat.jiopay.co.in/pg/api/v2').replace(/\/+$/, '');
const commandUrl = (process.env.JIOONEPAY_STATUS_URL || 'https://uat.jiopay.co.in/tsp/pg/api/command').replace(/\/+$/, '');
const returnUrl = process.env.JIOONEPAY_RETURN_URL || 'https://society-management-system-jade.vercel.app/api/billing/jioonepay/callback';
const clientUrl = (process.env.CLIENT_URL || 'https://society-management-system-jade.vercel.app').replace(/\/+$/, '');

// Detect if real JioOnePay merchant credentials are configured or placeholders
const isRealCredentials = Boolean(
  merchantId &&
  !merchantId.toLowerCase().includes('placeholder') &&
  secretKey &&
  !secretKey.toLowerCase().includes('placeholder')
);

if (isRealCredentials) {
  console.log('✅ JioOnePay initialized for merchant:', merchantId);
} else {
  console.log('ℹ️ JioOnePay running in sandbox / simulated payment gateway mode');
}

/**
 * Format Date as YYYYMMDDHHMMSS (required by JioOnePay txnDate)
 */
const formatTxnDate = (date = new Date()) => {
  const pad = (n) => String(n).padStart(2, '0');
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join('');
};

/**
 * Generate a unique merchantTxnNo (alphanumeric, max 20 chars)
 */
const generateMerchantTxnNo = (prefix = 'DR') => {
  const ts = Date.now().toString().slice(-10);
  const rand = Math.random().toString(36).substring(2, 8).toUpperCase();
  return `${prefix}${ts}${rand}`.replace(/[^a-zA-Z0-9]/g, '').slice(0, 20);
};

/**
 * Compute JioOnePay HMAC-SHA256 secureHash:
 * Sort keys alphabetically (excluding secureHash), concatenate non-empty values without delimiter.
 */
const generateSecureHash = (payload = {}, key = secretKey) => {
  const sortedKeys = Object.keys(payload)
    .filter((k) => k !== 'secureHash' && payload[k] !== undefined && payload[k] !== null && payload[k] !== '')
    .sort();

  const messageString = sortedKeys.map((k) => String(payload[k])).join('');
  return crypto
    .createHmac('sha256', key)
    .update(messageString)
    .digest('hex');
};

/**
 * Timing-safe comparison for secureHash validation
 */
const verifySecureHash = (payload = {}, receivedHash = '', key = secretKey) => {
  if (!receivedHash || typeof receivedHash !== 'string') return false;
  const expectedHash = generateSecureHash(payload, key);
  const expectedBuf = Buffer.from(expectedHash.toLowerCase(), 'utf8');
  const receivedBuf = Buffer.from(receivedHash.toLowerCase(), 'utf8');
  if (expectedBuf.length !== receivedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, receivedBuf);
};

/**
 * Initiate a JioOnePay Sale (hosted checkout via initiateSale API v2)
 */
const initiateSale = async ({
  amount,
  merchantTxnNo,
  customerEmailID = '',
  customerMobileNo = '',
  currencyCode = '356',
  payType = '0',
  addlParam1 = '',
  addlParam2 = '',
  callbackUrl = returnUrl,
}) => {
  const txnNo = merchantTxnNo || generateMerchantTxnNo('JOP');
  const formattedAmount = Number(amount).toFixed(2);
  const txnDate = formatTxnDate();

  if (isRealCredentials) {
    const requestPayload = {
      merchantId,
      ...(aggregatorId ? { aggregatorId } : {}),
      merchantTxnNo: txnNo,
      amount: formattedAmount,
      currencyCode,
      payType,
      customerEmailID: customerEmailID || 'resident@dwarkeshratna.org',
      ...(customerMobileNo ? { customerMobileNo: String(customerMobileNo).replace(/\D/g, '').slice(-10) } : {}),
      transactionType: 'SALE',
      txnDate,
      returnURL: callbackUrl,
      ...(addlParam1 ? { addlParam1 } : {}),
      ...(addlParam2 ? { addlParam2 } : {}),
    };

    requestPayload.secureHash = generateSecureHash(requestPayload);

    const endpoint = `${baseUrl}/initiateSale`;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
      },
      body: JSON.stringify(requestPayload),
    });

    const data = await response.json();

    if (!response.ok || data.responseCode !== 'R1000') {
      const errMsg = data.respDescription || data.responseDescription || data.message || `JioOnePay initiateSale failed (${data.responseCode || response.status})`;
      const err = new Error(errMsg);
      err.gatewayResponse = data;
      throw err;
    }

    const checkoutUrl = data.redirectURI && data.tranCtx
      ? `${data.redirectURI}${data.redirectURI.includes('?') ? '&' : '?'}tranCtx=${encodeURIComponent(data.tranCtx)}`
      : data.redirectURI;

    return {
      merchantTxnNo: data.merchantTxnNo || txnNo,
      tranCtx: data.tranCtx || '',
      redirectURI: data.redirectURI || '',
      checkoutUrl,
      amount: formattedAmount,
      amountInPaise: Math.round(Number(amount) * 100),
      currency: 'INR',
      currencyCode,
      responseCode: data.responseCode,
      merchantId,
      isSimulated: false,
    };
  }

  // Simulated JioOnePay Sale for development / sandbox without merchant credentials
  return {
    merchantTxnNo: txnNo,
    tranCtx: `sim_ctx_${Date.now().toString(36)}${Math.random().toString(36).substring(2, 8)}`,
    redirectURI: '',
    checkoutUrl: '',
    amount: formattedAmount,
    amountInPaise: Math.round(Number(amount) * 100),
    currency: 'INR',
    currencyCode,
    responseCode: 'R1000',
    merchantId: merchantId || 'JOP_TEST_DWARKESH',
    isSimulated: true,
  };
};

/**
 * Verify a JioOnePay payment callback/payload signature
 */
const verifyPaymentResponse = (payload = {}) => {
  const { merchantTxnNo, txnID, paymentID, secureHash, responseCode } = payload;
  if (!merchantTxnNo) return { isValid: false, message: 'Missing merchantTxnNo.' };

  if (isRealCredentials) {
    if (!secureHash) {
      return { isValid: false, message: 'Missing secureHash in JioOnePay response.' };
    }
    const isHashValid = verifySecureHash(payload, secureHash);
    if (!isHashValid) {
      return { isValid: false, message: 'Invalid JioOnePay secureHash signature.' };
    }
    const isSuccess = responseCode === '0000' || responseCode === '000';
    return {
      isValid: isSuccess,
      responseCode,
      message: payload.respDescription || (isSuccess ? 'Transaction successful' : 'Transaction failed or pending'),
    };
  }

  // Sandbox simulation mode: accept simulated hash/payment payload
  if (txnID || paymentID || secureHash) {
    const isSuccess = !responseCode || responseCode === '0000' || responseCode === '000';
    return {
      isValid: isSuccess,
      responseCode: responseCode || '0000',
      message: isSuccess ? 'Sandbox transaction verified' : 'Sandbox transaction failed',
    };
  }

  return { isValid: false, message: 'Invalid simulated JioOnePay response.' };
};

/**
 * Server-to-server Status Check via JioOnePay Command API
 */
const checkTransactionStatus = async ({ merchantTxnNo, originalTxnNo, amount }) => {
  const txnToCheck = originalTxnNo || merchantTxnNo;
  if (!txnToCheck) throw new Error('merchantTxnNo is required for status check');

  if (!isRealCredentials) {
    return {
      merchantTxnNo: txnToCheck,
      originalTxnNo: txnToCheck,
      responseCode: '0000',
      respDescription: 'Transaction successful (Sandbox)',
      txnStatus: 'SUC',
      isSimulated: true,
    };
  }

  const formPayload = {
    merchantId,
    ...(aggregatorId ? { aggregatorID: aggregatorId } : {}),
    merchantTxnNo: txnToCheck,
    originalTxnNo: txnToCheck,
    amount: Number(amount).toFixed(2),
    transactionType: 'STATUS',
  };
  formPayload.secureHash = generateSecureHash(formPayload);

  const response = await fetch(commandUrl, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams(formPayload).toString(),
  });

  const data = await response.json();
  return {
    ...data,
    isSimulated: false,
  };
};

module.exports = {
  initiateSale,
  verifyPaymentResponse,
  checkTransactionStatus,
  generateSecureHash,
  verifySecureHash,
  generateMerchantTxnNo,
  formatTxnDate,
  isConfigured: isRealCredentials,
  merchantId: merchantId || 'JOP_TEST_DWARKESH',
  baseUrl,
  commandUrl,
  returnUrl,
  clientUrl,
};
