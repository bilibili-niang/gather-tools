import { useCrud } from '../../../../lib'
import { coreT } from '../../../locale'
import type { CreateRoleData } from '../../../api/permission'

const { onCreate, onUpdate } = useCrud<CreateRoleData>({
  title: () => coreT('perm.role.crudTitle'),
  createTitle: () => coreT('perm.role.add'),
  updateTitle: () => coreT('perm.role.editTitle'),
  defaultValue() {
    return {
      name: '',
      displayName: '',
      description: '',
      status: 1,
      isDefault: false
    }
  },
  retrieve(value) {
    return {
      ...value
    }
  },
  schema: (type) => {
    const isCreate = type === 'create'
    return {
      type: 'object',
      properties: {
        name: {
          title: coreT('perm.field.roleName'),
          type: 'string',
          required: true,
          config: {
            placeholder: coreT('perm.field.roleNamePh'),
            disabled: !isCreate
          }
        },
        displayName: {
          title: coreT('perm.field.displayName'),
          type: 'string',
          required: true,
          config: {
            placeholder: isCreate ? coreT('perm.field.displayNamePhCreate') : coreT('perm.field.displayNamePh')
          }
        },
        description: {
          title: coreT('perm.field.description'),
          type: 'string',
          widget: 'textarea',
          config: {
            placeholder: coreT('perm.field.descriptionPh'),
            rows: 3
          }
        },
        status: {
          title: coreT('perm.field.status'),
          type: 'boolean',
          default: true,
          widget: 'switch',
          config: {
            numberMode: true
          }
        },
        isDefault: {
          title: coreT('perm.field.isDefault'),
          type: 'boolean',
          default: false,
          widget: 'switch'
        }
      },
      required: isCreate ? ['name', 'displayName'] : ['displayName']
    }
  }
})

export { onCreate, onUpdate }