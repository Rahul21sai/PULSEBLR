import mongoose, { Schema, type Model, type Types } from 'mongoose';

export interface ICardExchange {
  _id: Types.ObjectId;
  tokenHash: string;
  issuerId: string;
  issuerCardHash: string;
  eventId?: Types.ObjectId;
  expiresAt: Date;
  acceptedBy?: string;
  /** An anonymous claim has no account. Store only its retry fingerprint. */
  guestReceipt?: string;
  issuerPersonId?: Types.ObjectId;
  recipientPersonId?: Types.ObjectId;
}

const schema = new Schema<ICardExchange>({
  tokenHash: { type: String, required: true, unique: true },
  issuerId: { type: String, required: true, index: true },
  issuerCardHash: { type: String, required: true },
  eventId: Schema.Types.ObjectId,
  expiresAt: { type: Date, required: true, expires: 0 },
  acceptedBy: { type: String, index: true, sparse: true },
  guestReceipt: String,
  issuerPersonId: Schema.Types.ObjectId,
  recipientPersonId: Schema.Types.ObjectId,
}, { versionKey: false });

const CardExchange: Model<ICardExchange> =
  mongoose.models.CardExchange || mongoose.model<ICardExchange>('CardExchange', schema);
export default CardExchange;
