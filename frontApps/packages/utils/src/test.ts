import dayjs from 'dayjs'

/** 校验日期 YYYY-MM-DD 格式 */
export const validateDate = (dateStr: string) => {
  if (!/^(19|20)\d\d[-](0[1-9]|1[012])[-](0[1-9]|[12][0-9]|3[01])$/.test(dateStr)) {
    return false
  }
  return dayjs(dateStr, 'YYYY-MM-DD', true).isValid()
}

/**
 * 验证给定的字符串是否为有效的电子邮件地址。
 *
 * @param email 要验证的电子邮件地址
 * @returns 如果是有效电子邮件地址返回true，否则返回false
 */
export const validateEmail = (email: string) => {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}

/**
 * 验证给定的字符串是否为中国大陆的银行卡号。
 *
 * @param cardNumber 要验证的银行卡号
 * @returns 如果是有效银行卡号返回true，否则返回false
 */
export const validateBankCardNumber = (cardNumber: string) => {
  return /^([1-9]{1})(\d{15}|\d{18})$/.test(cardNumber)
}
