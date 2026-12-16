declare module 'jsonwebtoken' {
  export interface JwtPayload {
    [key: string]: any
  }

  export function sign(
    payload: string | object | Buffer,
    secretOrPrivateKey: string | Buffer,
    options?: {
      expiresIn?: string | number
      [key: string]: any
    }
  ): string

  export function verify(
    token: string,
    secretOrPublicKey: string | Buffer,
    options?: {
      [key: string]: any
    }
  ): string | JwtPayload

  export function decode(
    token: string,
    options?: {
      complete?: boolean
      json?: boolean
    }
  ): null | JwtPayload | { [key: string]: any }
}

export default jsonwebtoken
