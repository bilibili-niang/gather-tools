import { useCrud } from '../../../../lib'
import { coreT } from '../../../locale'

const { onCreate, onUpdate } = useCrud({
  title: () => coreT('perm.basic.crudTitle'),
  defaultValue() {
    return {
      userName: '',
      phoneNumber: '',
      password: ''
    }
  },
  schema: () => {
    return {
      type: 'object',
      properties: {
        userName: {
          title: coreT('perm.field.userName'),
          type: 'string',
          required: true,
          config: {
            placeholder: coreT('perm.field.userNamePh2')
          }
        },
        phoneNumber: {
          title: coreT('perm.field.account'),
          type: 'string',
          required: true,
          config: {
            placeholder: coreT('perm.field.accountPh')
          }
        },
        password: {
          title: coreT('perm.field.accountPassword'),
          type: 'string',
          required: true,
          condition: (rootV: any) => {
            return rootV?.isEditor != true
          },
          config: {
            placeholder: coreT('perm.field.accountPasswordPh')
          }
        },
      }
    }
  }
})

export {
  onCreate,
  onUpdate
}