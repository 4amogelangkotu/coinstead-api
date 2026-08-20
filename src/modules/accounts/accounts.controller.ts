import { Request, Response } from "express";
import * as accountsService from "./accounts.service";

export async function listAccountsHandler(req: Request, res: Response) {
  const accounts = await accountsService.listAccounts(req.user!.sub);
  res.json(accounts);
}

export async function getAccountHandler(req: Request, res: Response) {
  const account = await accountsService.getAccount(req.user!.sub, req.params.id);
  res.json(account);
}

export async function createAccountHandler(req: Request, res: Response) {
  const account = await accountsService.createAccount(req.user!.sub, req.body);
  res.status(201).json(account);
}

export async function updateAccountHandler(req: Request, res: Response) {
  const account = await accountsService.updateAccount(req.user!.sub, req.params.id, req.body);
  res.json(account);
}

export async function deleteAccountHandler(req: Request, res: Response) {
  await accountsService.deleteAccount(req.user!.sub, req.params.id);
  res.status(204).send();
}
