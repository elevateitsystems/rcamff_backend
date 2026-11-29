import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { CreateUserAdminDto } from './dto/create-user.dto';
import { UpdateUserAdminDto } from './dto/update-user.dto';
import { PrismaService } from '../../../prisma/prisma.service';
import { UserRepository } from '../../../common/repository/user/user.repository';
import appConfig from '../../../config/app.config';
import { SazedStorage } from '../../../common/lib/Disk/SazedStorage';
import { DateHelper } from '../../../common/helper/date.helper';
import { Role, isAdminRole } from '../../../common/guard/role/role.enum';

@Injectable()
export class UserService {
  constructor(private prisma: PrismaService) {}

  private async getActorType(actorId: string): Promise<string | null> {
    const actor = await this.prisma.user.findUnique({
      where: { id: actorId },
      select: { type: true },
    });
    return actor?.type ?? null;
  }

  /**
   * Admin-level accounts (admin / super_admin) can only be created, changed,
   * or deleted by a super admin. Nobody can change their own role or delete
   * their own account here.
   */
  private async assertCanManage(
    actorId: string,
    {
      targetId,
      newType,
      action,
    }: { targetId?: string; newType?: string; action: 'create' | 'update' | 'delete' },
  ) {
    const actorType = await this.getActorType(actorId);
    const actorIsSuperAdmin = actorType === Role.SUPER_ADMIN;

    if (newType && isAdminRole(newType) && !actorIsSuperAdmin) {
      throw new ForbiddenException(
        'Only a super admin can assign admin or super_admin roles',
      );
    }

    if (!targetId) return;

    if (targetId === actorId && (action === 'delete' || newType)) {
      throw new ForbiddenException(
        'You cannot change your own role or delete your own account',
      );
    }

    const target = await this.prisma.user.findUnique({
      where: { id: targetId },
      select: { type: true },
    });
    if (!target) {
      throw new NotFoundException('User not found');
    }
    if (isAdminRole(target.type) && !actorIsSuperAdmin && targetId !== actorId) {
      throw new ForbiddenException(
        'Only a super admin can modify or delete admin accounts',
      );
    }
  }

  async create(actorId: string, createUserAdminDto: CreateUserAdminDto) {
    await this.assertCanManage(actorId, {
      newType: createUserAdminDto.type,
      action: 'create',
    });
    try {
      const user = await UserRepository.createUser(createUserAdminDto);

      if (user.success) {
        return {
          success: user.success,
          message: user.message,
        };
      } else {
        return {
          success: user.success,
          message: user.message,
        };
      }
    } catch (error) {
      return {
        success: false,
        message: error.message,
      };
    }
  }

  async findAll({
    q,
    type,
    approved,
  }: {
    q?: string;
    type?: string;
    approved?: string;
  }) {
    try {
      const where_condition = {};
      if (q) {
        where_condition['OR'] = [
          { name: { contains: q, mode: 'insensitive' } },
          { email: { contains: q, mode: 'insensitive' } },
        ];
      }

      if (type) {
        where_condition['type'] = type;
      }

      if (approved) {
        where_condition['approved_at'] =
          approved == 'approved' ? { not: null } : { equals: null };
      }

      const users = await this.prisma.user.findMany({
        where: {
          ...where_condition,
        },
        select: {
          id: true,
          name: true,
          email: true,
          phone_number: true,
          address: true,
          type: true,
          approved_at: true,
          created_at: true,
          updated_at: true,
        },
      });

      return {
        success: true,
        data: users,
      };
    } catch (error) {
      return {
        success: false,
        message: error.message,
      };
    }
  }

  async findOne(id: string) {
    try {
      const user = await this.prisma.user.findUnique({
        where: {
          id: id,
        },
        select: {
          id: true,
          name: true,
          email: true,
          type: true,
          phone_number: true,
          approved_at: true,
          created_at: true,
          updated_at: true,
          avatar: true,
          billing_id: true,
        },
      });

      // add avatar url to user
      if (user.avatar) {
        user['avatar_url'] = SazedStorage.url(
          appConfig().storageUrl.avatar + user.avatar,
        );
      }

      if (!user) {
        return {
          success: false,
          message: 'User not found',
        };
      }

      return {
        success: true,
        data: user,
      };
    } catch (error) {
      return {
        success: false,
        message: error.message,
      };
    }
  }

  async approve(id: string) {
    try {
      const user = await this.prisma.user.findUnique({
        where: { id: id },
      });
      if (!user) {
        return {
          success: false,
          message: 'User not found',
        };
      }
      await this.prisma.user.update({
        where: { id: id },
        data: { approved_at: DateHelper.now() },
      });
      return {
        success: true,
        message: 'User approved successfully',
      };
    } catch (error) {
      return {
        success: false,
        message: error.message,
      };
    }
  }

  async reject(id: string) {
    try {
      const user = await this.prisma.user.findUnique({
        where: { id: id },
      });
      if (!user) {
        return {
          success: false,
          message: 'User not found',
        };
      }
      await this.prisma.user.update({
        where: { id: id },
        data: { approved_at: null },
      });
      return {
        success: true,
        message: 'User rejected successfully',
      };
    } catch (error) {
      return {
        success: false,
        message: error.message,
      };
    }
  }

  async update(
    actorId: string,
    id: string,
    updateUserAdminDto: UpdateUserAdminDto,
  ) {
    await this.assertCanManage(actorId, {
      targetId: id,
      newType: updateUserAdminDto.type,
      action: 'update',
    });
    try {
      const user = await UserRepository.updateUser(id, updateUserAdminDto);

      if (user.success) {
        return {
          success: user.success,
          message: user.message,
        };
      } else {
        return {
          success: user.success,
          message: user.message,
        };
      }
    } catch (error) {
      return {
        success: false,
        message: error.message,
      };
    }
  }

  async remove(actorId: string, id: string) {
    await this.assertCanManage(actorId, { targetId: id, action: 'delete' });
    try {
      const user = await UserRepository.deleteUser(id);
      return user;
    } catch (error) {
      return {
        success: false,
        message: error.message,
      };
    }
  }
}
