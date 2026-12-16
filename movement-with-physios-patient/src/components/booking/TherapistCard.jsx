import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../../constants/colors';
import { fonts } from '../../constants/fonts';

export default function TherapistCard({ therapist, onPress }) {
  return (
    <Pressable style={styles.card} onPress={onPress}>
      <View style={styles.topRow}>
        {/* Avatar */}
        <View style={styles.avatar}>
          <Text style={styles.avatarInitials}>
            {therapist.name.split(' ').slice(0, 2).map(function (w) { return w[0]; }).join('')}
          </Text>
        </View>

        {/* Name + spec block */}
        <View style={styles.nameBlock}>
          <Text style={styles.name}>{therapist.name}</Text>
          <Text style={styles.spec}>{therapist.spec}</Text>
        </View>
        <Ionicons name="chevron-forward" size={22} color={colors.primaryDark} />
      </View>
    </Pressable>
  );
}

var styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    marginBottom: 12,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.primaryLight,
    borderWidth: 2,
    borderColor: colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarInitials: {
    fontSize: fonts.md,
    fontWeight: fonts.bold,
    color: colors.primary,
  },
  nameBlock: {
    flex: 1,
    gap: 3,
  },
  name: {
    fontSize: fonts.md,
    fontWeight: fonts.bold,
    color: colors.textDark,
  },
  spec: {
    fontSize: fonts.sm,
    color: colors.textMedium,
  },
});
